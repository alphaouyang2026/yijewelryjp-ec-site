import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { Hono } from 'hono';

/** The frontend's production build (`npm run build`). */
export const WEB_DIST = join(import.meta.dirname, '../../web/dist');

const CONTENT_TYPES: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
};

/** The frontend's index.html, which the API makes every page's HTML from. */
export function shellHtml(): Promise<string> {
  return readFile(join(WEB_DIST, 'index.html'), 'utf8');
}

/** The build's hashed files, which CloudFront serves at /assets (packages/infra/lib/shop-stack.ts); every other path is the API's. */
export function builtFiles() {
  return new Hono().get('/assets/:name', async (c) => {
    const name = c.req.param('name');
    if (!/^[\w.-]+$/.test(name)) return c.notFound();
    try {
      const body = new Uint8Array(await readFile(join(WEB_DIST, 'assets', name)));
      return c.body(body, 200, { 'Content-Type': CONTENT_TYPES[extname(name)] ?? 'application/octet-stream' });
    } catch {
      return c.notFound();
    }
  });
}
