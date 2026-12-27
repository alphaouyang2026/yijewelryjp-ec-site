import type { Locale } from '../../shared-kernel/locale';
import type { PageDescription, ProductDetail } from '../application/describe-page';
import { BRAND_NAME } from '../application/page-texts';
import { escapeMarkup, LANGUAGE_TAGS, pageInEachLocale, pageUrl } from './page-urls';

const OG_LOCALES: Record<Locale, string> = { ja: 'ja_JP', zh: 'zh_CN', en: 'en_US' };

const AVAILABILITY: Record<ProductDetail['stockStatus'], string> = {
  in_stock: 'https://schema.org/InStock',
  low_stock: 'https://schema.org/LimitedAvailability',
  sold_out: 'https://schema.org/OutOfStock',
};

/**
 * Marks every tag written for a page. The frontend removes them once the
 * visitor moves to another page, which they do not describe
 * (packages/web/src/app/serverHead.ts).
 */
const PAGE_TAG = 'data-page-head';

/**
 * The React app's HTML shell (packages/web/index.html, as built), and what a
 * page's own HTML changes in it: the language, the title, and tags about the
 * page. Throws at once if the shell lacks what it is to change.
 */
export function htmlShell({ html, siteUrl }: { html: string; siteUrl: string }) {
  const htmlTag = /<html lang="ja">/;
  const title = /<title>[^<]*<\/title>/;
  const image = /<meta property="og:image" content="([^"]+)"\s*\/?>/;
  const logo = image.exec(html)?.[1];
  if (!htmlTag.test(html) || !title.test(html) || !logo) {
    throw new Error('The HTML shell must have <html lang="ja">, a <title> and an og:image');
  }

  return {
    /** The shell as it was built: no page's own. */
    plain: html,
    /** The shell for `page`. */
    of(page: PageDescription): string {
      // Replaced with functions: in a replacement string, a `$` in the owner's text would have a meaning.
      return html
        .replace(image, '')
        .replace(htmlTag, () => `<html lang="${LANGUAGE_TAGS[page.locale]}">`)
        .replace(title, () => [`<title>${escapeMarkup(page.title)}</title>`, ...pageTags(page)].join('\n    '));
    },
  };

  function pageTags(page: PageDescription): string[] {
    if (page.kind !== 'public') return [meta('name', 'robots', 'noindex')];
    const { locale, path, title, description, product } = page;
    const url = pageUrl(siteUrl, locale, path);
    const photo = product?.photos[0];
    return [
      ...(description === null ? [] : [meta('name', 'description', description)]),
      link({ rel: 'canonical', href: url }),
      ...pageInEachLocale(siteUrl, path).map((alternate) => link({ rel: 'alternate', ...alternate })),
      meta('property', 'og:site_name', BRAND_NAME),
      meta('property', 'og:type', product ? 'product' : 'website'),
      meta('property', 'og:title', title),
      ...(description === null ? [] : [meta('property', 'og:description', description)]),
      meta('property', 'og:url', url),
      meta('property', 'og:locale', OG_LOCALES[locale]),
      meta('property', 'og:image', `${siteUrl}${photo?.url ?? logo}`),
      ...(photo ? [meta('property', 'og:image:alt', photo.alt)] : []),
      // X shows a photo across the post, and the logo small beside the text.
      meta('name', 'twitter:card', photo ? 'summary_large_image' : 'summary'),
      ...(product ? [jsonLd(productData(product, url))] : []),
    ];
  }

  function productData(product: ProductDetail, url: string) {
    return {
      '@context': 'https://schema.org',
      '@type': 'Product',
      name: product.name,
      description: product.description,
      url,
      image: product.photos.length > 0 ? product.photos.map((photo) => `${siteUrl}${photo.url}`) : undefined,
      category: product.category?.name,
      material: product.materials ?? undefined,
      brand: { '@type': 'Brand', name: BRAND_NAME },
      offers: product.variants.map((variant) => ({
        '@type': 'Offer',
        name: variant.label,
        sku: variant.sku,
        price: variant.priceYen,
        priceCurrency: 'JPY',
        availability: AVAILABILITY[variant.stockStatus],
        url,
      })),
    };
  }
}

function meta(key: 'name' | 'property', name: string, content: string): string {
  return `<meta ${key}="${name}" content="${escapeMarkup(content)}" ${PAGE_TAG} />`;
}

function link(attributes: Record<string, string>): string {
  const written = Object.entries(attributes).map(([name, value]) => `${name}="${escapeMarkup(value)}"`);
  return `<link ${written.join(' ')} ${PAGE_TAG} />`;
}

/** Structured data. `<` is written as an escape, so no text in it can end the script. */
function jsonLd(data: unknown): string {
  return `<script type="application/ld+json" ${PAGE_TAG}>${JSON.stringify(data).replaceAll('<', '\\u003c')}</script>`;
}
