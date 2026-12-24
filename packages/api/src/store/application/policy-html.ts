import MarkdownIt from 'markdown-it';
import cjkFriendly from 'markdown-it-cjk-friendly';
import sanitizeHtml from 'sanitize-html';

/**
 * The owner's Markdown as HTML that is safe to put in a page
 * (docs/adr/0013-store-settings-and-policy-pages.md). HTML in the Markdown is
 * shown as text, never as tags, and links to script are not made; then only
 * known tags and attributes are let through, should the renderer ever let
 * more pass. Line breaks are kept as the owner typed them: Japanese text has
 * no spaces to join lines with.
 */
export function policyHtml(source: string): string {
  return sanitizeHtml(markdown.render(source), ALLOWED);
}

// By Markdown's own rules, **（税込）** right before a kana or a Chinese
// character is not bold but shows its asterisks; cjkFriendly makes it bold.
const markdown = new MarkdownIt({ html: false, breaks: true }).use(cjkFriendly);

const ALLOWED: sanitizeHtml.IOptions = {
  allowedTags: [
    'h2', 'h3', 'h4', 'p', 'br', 'hr', 'ul', 'ol', 'li', 'strong', 'em', 's', 'a', 'blockquote', 'code', 'pre',
    'table', 'thead', 'tbody', 'tr', 'th', 'td',
  ],
  // A list that goes on after a paragraph keeps its number, which clauses are referred to by.
  allowedAttributes: { a: ['href', 'rel'], ol: ['start'], th: ['style'], td: ['style'] },
  // A table column's alignment.
  allowedStyles: { '*': { 'text-align': [/^(left|center|right)$/] } },
  allowedSchemes: ['http', 'https', 'mailto', 'tel'],
  allowProtocolRelative: false,
  transformTags: {
    // The page's title is its h1, so the text's headings start one level down.
    h1: 'h2',
    h2: 'h3',
    h3: 'h4',
    h5: 'h4',
    h6: 'h4',
    a: (tagName, { href = '' }) => ({
      tagName,
      attribs: { href, ...(/^https?:/i.test(href) && { rel: 'noopener noreferrer' }) },
    }),
  },
};
