import { Hono } from 'hono';
import * as z from 'zod';
import { version } from '../../interface/form-fields';
import { localeQuery } from '../../interface/locale-query';
import type {
  CreateCategory,
  DeleteCategory,
  ListAdminCategories,
  RenameCategory,
  ReorderCategories,
} from '../application/manage-categories';
import { catalogJsonBody, categoryName, categoryOrderBody, slug, slugParam, versionQuery } from './admin-catalog-input';
import { changeResponse } from './catalog-change-response';

const newCategoryBody = z.object({ slug, name: categoryName });
const renameBody = z.object({ name: categoryName, version });

/** The admin's categories, behind the owner-only guard (mounted in the admin route group). */
export function adminCategoryRoutes(useCases: {
  listAdminCategories: ListAdminCategories;
  createCategory: CreateCategory;
  renameCategory: RenameCategory;
  deleteCategory: DeleteCategory;
}) {
  return new Hono()
    .get('/', localeQuery, async (c) => c.json(await useCases.listAdminCategories(c.req.valid('query')), 200))
    .post('/', catalogJsonBody(newCategoryBody), async (c) =>
      changeResponse(c, await useCases.createCategory(c.req.valid('json')), 201),
    )
    .put('/:slug', slugParam, catalogJsonBody(renameBody), async (c) =>
      changeResponse(
        c,
        await useCases.renameCategory({
          category: { slug: c.req.valid('param').slug, version: c.req.valid('json').version },
          name: c.req.valid('json').name,
        }),
        200,
      ),
    )
    .delete('/:slug', slugParam, versionQuery, async (c) =>
      changeResponse(
        c,
        await useCases.deleteCategory({
          category: { slug: c.req.valid('param').slug, version: c.req.valid('query').version },
        }),
        200,
      ),
    );
}

/** The categories' order (its own path, so no category slug can clash with it). */
export function categoryOrderRoutes(useCases: { reorderCategories: ReorderCategories }) {
  return new Hono().put('/', localeQuery, catalogJsonBody(categoryOrderBody), async (c) =>
    changeResponse(
      c,
      await useCases.reorderCategories({ order: c.req.valid('json').categories, locale: c.req.valid('query').locale }),
      200,
    ),
  );
}
