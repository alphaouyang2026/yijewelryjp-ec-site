import allItemsBanner from '../../../assets/storefront/banner-all-items.jpg';
import braceletsBanner from '../../../assets/storefront/banner-bracelets.jpg';
import earringsBanner from '../../../assets/storefront/banner-earrings.jpg';
import necklacesBanner from '../../../assets/storefront/banner-necklaces.jpg';
import ringsBanner from '../../../assets/storefront/banner-rings.jpg';
import bracelets from '../../../assets/storefront/bracelets.jpg';
import earrings from '../../../assets/storefront/earrings.jpg';
import necklaces from '../../../assets/storefront/necklaces.jpg';
import rings from '../../../assets/storefront/rings.jpg';
import thankYou from '../../../assets/storefront/thank-you.jpg';

// The storefront's own pictures, light and charcoal ones in turn (product
// photos come from the API). They are 3D renderings standing in for the brand's photos: replace the
// files in assets/storefront, under the same names, before the store opens.

export const thankYouPicture = thankYou;

/** `banner` is wide, with the piece on its right and room for text on its left. `ground` is how it is: text over it goes with it. */
export type BannerPicture = { banner: string; ground: 'dark' | 'light'; label: string };

/** `src` is upright, on the same ground as the banner. */
type CategoryPicture = BannerPicture & { src: string };

export const allItemsPicture: BannerPicture = {
  banner: allItemsBanner,
  ground: 'light',
  label: 'All Items',
};

/**
 * Pictures and English labels of the categories, by slug. The owner names
 * categories in the admin, so one may have neither: it then shows by its name
 * alone, on the plain ground.
 */
const CATEGORY_PICTURES: Partial<Record<string, CategoryPicture>> = {
  rings: { src: rings, banner: ringsBanner, ground: 'dark', label: 'Rings' },
  necklaces: { src: necklaces, banner: necklacesBanner, ground: 'light', label: 'Necklaces' },
  earrings: { src: earrings, banner: earringsBanner, ground: 'dark', label: 'Earrings' },
  bracelets: { src: bracelets, banner: braceletsBanner, ground: 'light', label: 'Bracelets' },
};

export function categoryPicture(slug: string): CategoryPicture | undefined {
  return Object.hasOwn(CATEGORY_PICTURES, slug) ? CATEGORY_PICTURES[slug] : undefined;
}
