import type { createBrowserRouter } from 'react-router';

/**
 * The page the visitor landed on came with tags about it in its HTML, which
 * the API wrote (packages/api/src/pages): its canonical URL, link preview and
 * structured data. Once the visitor moves to another page those are wrong,
 * and browsers share a page by its canonical URL, so they are removed then.
 * (Crawlers load each page by its own URL; the title is each page's own.)
 */
export function dropServerHeadOnLeaving(router: ReturnType<typeof createBrowserRouter>) {
  const landedOn = router.state.location.pathname;
  const unsubscribe = router.subscribe(({ location }) => {
    if (location.pathname === landedOn) return;
    for (const tag of document.head.querySelectorAll('[data-page-head]')) tag.remove();
    unsubscribe();
  });
}
