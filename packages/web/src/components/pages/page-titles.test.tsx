import { waitFor } from '@testing-library/react';
import { act } from 'react';
import { expect, test } from 'vitest';
import { emptyHomeData, mockApi } from '../../test/api-mocks';
import { renderRoute } from '../../test/render';
import { server } from '../../test/server';

test('moving from page to page changes the title, in the page’s locale', async () => {
  server.use(mockApi.home(emptyHomeData));
  const { router } = renderRoute('/');
  await waitFor(() => expect(document.title).toBe('Y&I Jewelry'));

  await act(() => router.navigate('/zh/cart'));
  await waitFor(() => expect(document.title).toBe('购物车 | Y&I Jewelry'));

  await act(() => router.navigate('/en/no/such/page'));
  await waitFor(() => expect(document.title).toBe('Page not found | Y&I Jewelry'));
  expect(document.querySelector('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
});
