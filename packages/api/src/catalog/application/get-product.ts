import type { Locale } from '../../shared-kernel/locale';
import { textIn, type LocalizedText } from '../../shared-kernel/localized-text';
import type { CategoryRepository } from '../domain/category';
import {
  byNewestListing,
  isListed,
  productStockStatus,
  variantStockStatus,
  type Product,
  type ProductRepository,
} from '../domain/product';
import type { StockStatus } from '../domain/stock-status';
import {
  categoryEntry,
  photoView,
  productSummary,
  type CatalogEntry,
  type PhotoView,
  type ProductSummary,
} from './catalog-views';

/** How many related products a product's page shows. */
const RELATED_PRODUCTS = 4;

export type ProductDetail = {
  slug: string;
  name: string;
  description: string;
  /** Details the owner may leave out are null then. */
  materials: string | null;
  dimensions: string | null;
  weight: string | null;
  care: string | null;
  /** In the owner's order: the first is the main photo. */
  photos: PhotoView[];
  category: CatalogEntry | null;
  stockStatus: StockStatus;
  variants: { sku: string; label: string; priceYen: number; stockStatus: StockStatus }[];
};

export type ProductPage = {
  product: ProductDetail;
  /** Other listed products to look at next: its category's first, then the rest, each newest first. */
  related: ProductSummary[];
  /** Every category, for the site's navigation. */
  categories: CatalogEntry[];
};

export type GetProduct = (query: { locale: Locale; slug: string }) => Promise<ProductPage | undefined>;

/** The other listed products, `product`'s category's first, then the rest, each newest first. */
function relatedTo(product: Product, products: Product[]): Product[] {
  const others = products.filter((other) => isListed(other) && other.slug !== product.slug).sort(byNewestListing);
  const inCategory = (other: Product) =>
    product.categorySlug !== undefined && other.categorySlug === product.categorySlug;
  return [...others.filter(inCategory), ...others.filter((other) => !inCategory(other))].slice(0, RELATED_PRODUCTS);
}

/** Use case: a listed product's details, with products related to it. Undefined for drafts, archived and unknown products. */
export function getProduct(deps: { categories: CategoryRepository; products: ProductRepository }): GetProduct {
  return async ({ locale, slug }) => {
    const [categories, products] = await Promise.all([deps.categories.listInDisplayOrder(), deps.products.all()]);
    const product = products.find((candidate) => candidate.slug === slug);
    if (!product || !isListed(product)) return undefined;

    const optional = (text: LocalizedText | undefined) => (text ? textIn(text, locale) : null);
    const category = categories.find((c) => c.slug === product.categorySlug);

    return {
      product: {
        slug: product.slug,
        name: textIn(product.name, locale),
        description: textIn(product.description, locale),
        materials: optional(product.materials),
        dimensions: optional(product.dimensions),
        weight: optional(product.weight),
        care: optional(product.care),
        photos: product.photos.map((photo) => photoView(photo, locale)),
        category: category ? categoryEntry(category, locale) : null,
        stockStatus: productStockStatus(product),
        variants: product.variants.map((variant) => ({
          sku: variant.sku,
          label: textIn(variant.label, locale),
          priceYen: variant.price.yen,
          stockStatus: variantStockStatus(variant),
        })),
      },
      related: relatedTo(product, products).map((other) => productSummary(other, locale)),
      categories: categories.map((c) => categoryEntry(c, locale)),
    };
  };
}
