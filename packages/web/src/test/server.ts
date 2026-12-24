import { setupServer } from 'msw/node';
import { emptyCart, mockApi, storeInfo } from './api-mocks';

/**
 * Intercepts the app's /api requests at the network level. Tests add handlers
 * with `server.use(...)`. Every store page's frame asks for the cart (for the
 * header's count) and the store's information (for the announcement bar and
 * the footer), so the cart is empty and the store has its `storeInfo` unless
 * a test says otherwise; these handlers stay when the tests' handlers are reset.
 */
export const server = setupServer(mockApi.cart(emptyCart), mockApi.store(storeInfo));
