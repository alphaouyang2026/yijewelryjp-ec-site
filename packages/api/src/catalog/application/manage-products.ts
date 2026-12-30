import type { Clock } from '../../shared-kernel/clock';
import type { Locale } from '../../shared-kernel/locale';
import type { LocalizedText } from '../../shared-kernel/localized-text';
import { yen } from '../../shared-kernel/money';
import type { StartUnitOfWork } from '../../shared-kernel/unit-of-work';
import type { CategoryRepository } from '../domain/category';
import {
  byLatestChange,
  changeStatus,
  leavesStatusAsIs,
  newProduct,
  positionsWithTakenSku,
  reviseProduct,
  type Product,
  type ProductContent,
  type ProductRepository,
  type ProductStatus,
  type ProductTexts,
  type RevisionProblem,
  type StatusChange,
} from '../domain/product';
import type { VersionedSlug } from '../domain/versioned-slug';
import { adminProduct, adminProductSummary, type AdminProduct, type AdminProductSummary } from './admin-catalog-views';
import type { CatalogChange, RuleViolation } from './catalog-changes';

type Deps = {
  products: ProductRepository;
  categories: CategoryRepository;
  startUnitOfWork: StartUnitOfWork;
  clock: Clock;
};

/**
 * How many times creating a product reads the catalog again and retries when
 * the slug or the category changed meanwhile, or another product was being put
 * into the same category.
 */
const ATTEMPTS = 3;

/**
 * What the owner enters for a product, already checked for form (the
 * interface layer validates each field): texts per locale, money as yen.
 */
export type ProductInput = ProductTexts & {
  categorySlug: string | null;
  featured: boolean;
  variants: { sku: string; label: LocalizedText; priceYen: number; onHandStock: number }[];
  /** In the owner's order, each a photo uploaded with a key from startPhotoUpload. */
  photos: { key: string; alt: LocalizedText }[];
};

/** How a change the owner asked for to a product ended. */
export type ProductChange = CatalogChange<AdminProduct>;

export type { StatusChange, VersionedSlug };
export { CATALOG_RULES } from './catalog-changes';
export {
  MAX_PRICE_YEN,
  OPTIONAL_PRODUCT_TEXTS,
  PRODUCT_STATUSES,
  REQUIRED_PRODUCT_TEXTS,
  type ProductTextField,
} from '../domain/product';

export type ListAdminProducts = (query: {
  locale: Locale;
  /** Only products in this status; every product without it. */
  status?: ProductStatus;
}) => Promise<{ products: AdminProductSummary[] }>;

/** Use case: the admin's product list, in every status (or one), the most recently changed first. */
export function listAdminProducts(deps: Pick<Deps, 'products' | 'categories'>): ListAdminProducts {
  return async ({ locale, status }) => {
    const [products, categories] = await Promise.all([deps.products.all(), deps.categories.listInDisplayOrder()]);
    return {
      products: products
        .filter((product) => status === undefined || product.status === status)
        .sort(byLatestChange)
        .map((product) => adminProductSummary(product, locale, categories)),
    };
  };
}

export type GetAdminProduct = (slug: string) => Promise<AdminProduct | undefined>;

/** Use case: one product, in any status, as the admin edits it. Undefined if there is none with `slug`. */
export function getAdminProduct(deps: Pick<Deps, 'products'>): GetAdminProduct {
  return async (slug) => {
    const product = await deps.products.bySlug(slug);
    return product && adminProduct(product);
  };
}

export type CreateProduct = (command: {
  slug: string;
  input: ProductInput;
}) => Promise<CatalogChange<AdminProduct, 'invalid' | 'stale'>>;

/** Use case: the owner creates a product. It starts as a draft, which customers do not see. */
export function createProduct(deps: Deps): CreateProduct {
  return async ({ slug, input }) => {
    // Another owner may take the slug or delete the category after the catalog
    // is read: the write is refused then, and the next attempt says why.
    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
      const [products, categories] = await Promise.all([deps.products.all(), deps.categories.listInDisplayOrder()]);
      const violations = [
        ...(products.some((product) => product.slug === slug) ? [{ path: 'slug', rule: 'slug_taken' } as const] : []),
        ...contentViolations(input, { otherProducts: products, categorySlugs: categories.map((c) => c.slug) }),
      ];
      if (violations.length > 0) return { outcome: 'invalid', violations };

      const product = newProduct(slug, productContent(input), deps.clock.now());
      const unit = deps.startUnitOfWork();
      deps.products.addIn(unit, product);
      if (product.categorySlug !== undefined) deps.categories.addProductIn(unit, product.categorySlug);
      if ((await unit.commit()) === 'committed') return { outcome: 'changed', changed: adminProduct(product) };
    }
    return { outcome: 'stale' };
  };
}

export type EditProduct = (command: { product: VersionedSlug; input: ProductInput }) => Promise<ProductChange>;

/**
 * Use case: the owner changes a product's content and variants, setting each
 * variant's on-hand stock directly, as of the version the owner saw. Its slug
 * and status stay as they are.
 */
export function editProduct(deps: Deps): EditProduct {
  return ({ product: seen, input }) => {
    // The category the product is moved into, if the edit moves it into one.
    let joined: string | undefined;
    return changeFrom(
      deps,
      seen,
      async (product) => {
        const [products, categories] = await Promise.all([deps.products.all(), deps.categories.listInDisplayOrder()]);
        const violations = contentViolations(input, {
          otherProducts: products.filter((other) => other.slug !== seen.slug),
          categorySlugs: categories.map((category) => category.slug),
        });
        const revised = reviseProduct(product, productContent(input), deps.clock.now());
        if (Array.isArray(revised)) violations.push(...revised.map(revisionViolation));
        if (violations.length > 0 || Array.isArray(revised)) return { outcome: 'invalid', violations };
        if (revised.categorySlug !== product.categorySlug) joined = revised.categorySlug;
        return revised;
      },
      {
        save: (revised) => (joined === undefined ? saveProduct(deps, revised) : saveIntoCategory(deps, revised, joined)),
      },
    );
  };
}

export type ChangeProductStatus = (command: { product: VersionedSlug; change: StatusChange }) => Promise<ProductChange>;

/**
 * Use case: the owner lists, unlists, archives or restores a product, as of
 * the version the owner saw. Archiving an archived
 * product succeeds and changes nothing, whatever version the owner saw: the
 * product is as the owner wants it, and nothing newer is overwritten.
 */
export function changeProductStatus(deps: Deps): ChangeProductStatus {
  return ({ product, change }) =>
    changeFrom(
      deps,
      product,
      (product) => changeStatus(product, change, deps.clock.now()) ?? { outcome: 'invalid_status_transition' },
      { leavesAsIs: (product) => leavesStatusAsIs(product, change) },
    );
}

/**
 * Applies `change` to the product the owner saw and saves it, if the owner
 * made it from the stored version: checked when the product is read, and
 * again when it is written, in case someone changed it in between. If
 * `leavesAsIs` the product, it succeeds without saving anything. `save`
 * writes the changed product where the product's item alone is not enough.
 */
async function changeFrom(
  deps: Pick<Deps, 'products'>,
  { slug, version }: VersionedSlug,
  change: (product: Product) => Promise<Product | ProductChange> | Product | ProductChange,
  {
    leavesAsIs = () => false,
    save = (changed) => saveProduct(deps, changed),
  }: {
    leavesAsIs?: (product: Product) => boolean;
    save?: (changed: Product) => Promise<ProductChange>;
  } = {},
): Promise<ProductChange> {
  const product = await deps.products.bySlug(slug);
  if (!product) return { outcome: 'not_found' };
  if (leavesAsIs(product)) return { outcome: 'changed', changed: adminProduct(product) };
  if (product.version !== version) return { outcome: 'stale' };

  const changed = await change(product);
  return 'outcome' in changed ? changed : save(changed);
}

async function saveProduct(deps: Pick<Deps, 'products'>, product: Product): Promise<ProductChange> {
  const saved = await deps.products.update(product);
  return saved === 'stale' ? { outcome: 'stale' } : { outcome: 'changed', changed: adminProduct(saved) };
}

/** Saves a product moved into the category `slug`, which must still be there when it is written. */
async function saveIntoCategory(
  deps: Pick<Deps, 'products' | 'categories' | 'startUnitOfWork'>,
  product: Product,
  slug: string,
): Promise<ProductChange> {
  const unit = deps.startUnitOfWork();
  deps.products.updateIn(unit, product);
  deps.categories.addProductIn(unit, slug);
  if ((await unit.commit()) === 'committed') {
    return { outcome: 'changed', changed: adminProduct({ ...product, version: product.version + 1 }) };
  }
  const categories = await deps.categories.listInDisplayOrder();
  return categories.some((category) => category.slug === slug)
    ? { outcome: 'stale' }
    : { outcome: 'invalid', violations: [{ path: 'categorySlug', rule: 'unknown_category' }] };
}

/** What in `input` breaks the catalog's rules, given every other product and the categories there are. */
function contentViolations(
  input: ProductInput,
  catalog: { otherProducts: readonly Product[]; categorySlugs: readonly string[] },
): RuleViolation[] {
  const violations: RuleViolation[] = [];
  if (input.categorySlug !== null && !catalog.categorySlugs.includes(input.categorySlug)) {
    violations.push({ path: 'categorySlug', rule: 'unknown_category' });
  }
  for (const position of positionsWithTakenSku(input.variants, catalog.otherProducts)) {
    violations.push({ path: `variants.${position}.sku`, rule: 'sku_taken' });
  }
  return violations;
}

/** The field of the edit form a revision problem is about. */
function revisionViolation(problem: RevisionProblem): RuleViolation {
  return problem.rule === 'below_reserved_stock'
    ? { path: `variants.${problem.position}.onHandStock`, rule: problem.rule }
    : { path: 'variants', rule: problem.rule };
}

function productContent({ categorySlug, variants, ...input }: ProductInput): ProductContent {
  return {
    ...input,
    categorySlug: categorySlug ?? undefined,
    variants: variants.map(({ priceYen, ...variant }) => ({ ...variant, price: yen(priceYen) })),
  };
}
