import type { Locale } from '../../shared-kernel/locale';
import type { LocalizedText } from '../../shared-kernel/localized-text';
import type { StartUnitOfWork } from '../../shared-kernel/unit-of-work';
import { namesEveryCategory, newCategory, type CategoryRepository } from '../domain/category';
import type { ProductRepository } from '../domain/product';
import type { VersionedSlug } from '../domain/versioned-slug';
import { adminCategory, adminCategoryEntry, type AdminCategory, type AdminCategoryEntry } from './admin-catalog-views';
import type { CatalogChange } from './catalog-changes';

type Deps = { categories: CategoryRepository };

/** How a change to a category ended. */
export type CategoryChange = CatalogChange<AdminCategory, 'invalid' | 'not_found' | 'stale'>;

export type ListAdminCategories = (query: { locale: Locale }) => Promise<{ categories: AdminCategoryEntry[] }>;

/** Use case: every category, in the owner's order, as the admin edits them. */
export function listAdminCategories(deps: Deps): ListAdminCategories {
  return async ({ locale }) => ({
    categories: (await deps.categories.listInDisplayOrder()).map((category) => adminCategoryEntry(category, locale)),
  });
}

export type CreateCategory = (command: {
  slug: string;
  name: LocalizedText;
}) => Promise<CatalogChange<AdminCategory, 'invalid'>>;

/** Use case: the owner creates a category. It comes after every other, in the admin and in the store. */
export function createCategory(deps: Deps): CreateCategory {
  return async ({ slug, name }) => {
    const category = newCategory(slug, name);
    if ((await deps.categories.add(category)) === 'slug_taken') {
      return { outcome: 'invalid', violations: [{ path: 'slug', rule: 'slug_taken' }] };
    }
    return { outcome: 'changed', changed: adminCategory(category) };
  };
}

export type RenameCategory = (command: { category: VersionedSlug; name: LocalizedText }) => Promise<CategoryChange>;

/** Use case: the owner renames a category, as of the version the owner saw. Its slug stays: URLs depend on it. */
export function renameCategory(deps: Deps): RenameCategory {
  return async ({ category: seen, name }) => {
    const category = (await deps.categories.listInDisplayOrder()).find((c) => c.slug === seen.slug);
    if (!category) return { outcome: 'not_found' };
    if (category.version !== seen.version) return { outcome: 'stale' };
    const saved = await deps.categories.update({ ...category, name });
    return saved === 'stale' ? { outcome: 'stale' } : { outcome: 'changed', changed: adminCategory(saved) };
  };
}

export type DeleteCategory = (command: {
  category: VersionedSlug;
}) => Promise<CatalogChange<{ slug: string }, 'not_found' | 'stale' | 'category_in_use'>>;

/**
 * Use case: the owner deletes a category no product is in, in any status, as
 * of the version the owner saw. The order of the three steps matters: reading
 * the category before its products means a product put into it after they are
 * read changes what was read, and the removal is refused.
 */
export function deleteCategory(
  deps: Deps & { products: ProductRepository; startUnitOfWork: StartUnitOfWork },
): DeleteCategory {
  return async ({ category: seen }) => {
    const category = (await deps.categories.listInDisplayOrder()).find((c) => c.slug === seen.slug);
    if (!category) return { outcome: 'not_found' };
    if (category.version !== seen.version) return { outcome: 'stale' };
    if ((await deps.products.inCategory(category.slug)).length > 0) return { outcome: 'category_in_use' };
    const unit = deps.startUnitOfWork();
    deps.categories.removeIn(unit, category);
    if ((await unit.commit()) === 'conflict') return { outcome: 'stale' };
    return { outcome: 'changed', changed: { slug: category.slug } };
  };
}

export type ReorderCategories = (command: {
  order: readonly VersionedSlug[];
  locale: Locale;
}) => Promise<CatalogChange<{ categories: AdminCategoryEntry[] }, 'stale'>>;

/**
 * Use case: the owner puts the categories in a new order, giving each one's
 * version as the owner saw it. Refused as stale if the owner's list is out of
 * date: a category changed, added, deleted, or missing from it.
 */
export function reorderCategories(deps: Deps): ReorderCategories {
  return async ({ order, locale }) => {
    const categories = await deps.categories.listInDisplayOrder();
    if (!namesEveryCategory(order, categories)) return { outcome: 'stale' };
    if ((await deps.categories.reorder(order)) === 'stale') return { outcome: 'stale' };
    return { outcome: 'changed', changed: await listAdminCategories(deps)({ locale }) };
  };
}
