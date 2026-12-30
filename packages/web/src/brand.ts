// The transparent logos kept at the repository root; Vite serves them as content-hashed assets.
import logoOnDark from '../../../assets/brand/yi-logo-gold-transparent.png';
import logoOnLight from '../../../assets/brand/yi-logo-light-transparent.png';

/** The logo for each ground: all gold on dark ones; onyx letters in a deeper gold ring on light ones. */
export const LOGO_URLS = { dark: logoOnDark, light: logoOnLight };

/**
 * The logo files' own pixel size, for the <img> width and height attributes:
 * they give the browser its square shape before a file loads, so nothing
 * shifts. Its size on screen comes from tokens.css (--logo-header, --logo-footer).
 */
export const LOGO_FILE_SIZE = { width: 480, height: 480 };

export const BRAND_NAME = 'Y&I Jewelry';
