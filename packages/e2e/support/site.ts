import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { Hono } from 'hono';

/** The frontend's production build (`npm run build`). */
export const WEB_DIST = join(import.meta.dirname, '../../web/dist');

const CONTENT_TYPES: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
};

/**
 * The frontend's build as CloudFront serves it (packages/infra/lib/shop-stack.ts):
 * a path whose last segment has a file extension is a file, and every other
 * path is a page, answered with the HTML shell.
 */
export function builtSite() {
  return new Hono().get('*', async (c) => {
    const lastSegment = c.req.path.split('/').at(-1) ?? '';
    const path = /\.[A-Za-z0-9]+$/.test(lastSegment) ? c.req.path : '/index.html';
    const file = join(WEB_DIST, path);
    if (!file.startsWith(WEB_DIST)) return c.notFound();
    try {
      const body = new Uint8Array(await readFile(file));
      return c.body(body, 200, {
        'Content-Type': CONTENT_TYPES[extname(file)] ?? 'application/octet-stream',
        'Cache-Control': 'no-cache',
      });
    } catch {
      return c.notFound();
    }
  });
}
