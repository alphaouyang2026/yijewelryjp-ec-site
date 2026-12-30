import type { LocalizedText } from '../../shared-kernel/localized-text';
import type { UnitOfWork } from '../../shared-kernel/unit-of-work';
import type { VersionedSlug } from './versioned-slug';

/** A group of products, such as rings or necklaces, that the site's navigation lists in the owner's order. */
export type Category = {
  readonly slug: string;
  readonly name: LocalizedText;
  /**
   * Which stored version of the category this is: 1 when created (0 if
   * stored before categories had versions), one more with each change
   * (renaming, or moving in the order). A change is saved
   * only onto the version it was made from.
   */
  readonly version: number;
  /**
   * How many times a product has been put into the category (0 if never).
   * It only goes up, and is no part of `version`: a category is deleted only
   * if no product was put into it since it was read.
   */
  readonly productJoins: number;
};

export interface CategoryRepository {
  /** Every category, in the order the shop owner arranged them. */
  listInDisplayOrder(): Promise<Category[]>;
  /** Stores a new category after every other; 'slug_taken' (and nothing stored) if a category already has its slug. */
  add(category: Category): Promise<'added' | 'slug_taken'>;
  /**
   * Stores `category`'s name as the next version and returns it as stored;
   * 'stale' (and nothing stored) if the stored category is no longer at
   * `category.version`.
   */
  update(category: Category): Promise<Category | 'stale'>;
  /**
   * Arranges the categories in `order`, each moving to its next version, all
   * or none: 'stale' (and nothing changed) if any is no longer at the version
   * given. `order` names every category once.
   */
  reorder(order: readonly VersionedSlug[]): Promise<'reordered' | 'stale'>;
  /**
   * Adds to `unit` that a product is put into the category `slug`; the unit's
   * commit is a conflict if there is no such category. Whatever writes a
   * product into a category it was not in must do this in the same unit.
   */
  addProductIn(unit: UnitOfWork, slug: string): void;
  /**
   * Adds to `unit` the removal of `category`; the unit's commit is a conflict
   * if the stored category is no longer at `category.version`, or a product
   * was put into it since it was read.
   */
  removeIn(unit: UnitOfWork, category: Category): void;
}

/** A new category, at version 1. */
export function newCategory(slug: string, name: LocalizedText): Category {
  return { slug, name, version: 1, productJoins: 0 };
}

/**
 * Whether `order` names exactly the categories there are, each once. An order
 * made before a category was added or deleted (or that leaves one out) does not.
 */
export function namesEveryCategory(order: readonly VersionedSlug[], categories: readonly Category[]): boolean {
  const slugs = new Set(order.map((entry) => entry.slug));
  return (
    slugs.size === order.length &&
    order.length === categories.length &&
    categories.every((category) => slugs.has(category.slug))
  );
}
