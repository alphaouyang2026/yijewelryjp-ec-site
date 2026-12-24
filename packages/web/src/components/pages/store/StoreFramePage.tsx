import { Outlet, useLoaderData } from 'react-router';
import type { StoreFrame } from './storeFrame';
import type { storeFrameLoader } from './storeFrameLoader';

/**
 * Every store page's frame: it reads the cart and the store's information
 * once, and gives them to the pages inside it for their header, announcement
 * bar and footer. A cart change reloads it (useRevalidator), so the count
 * follows the cart.
 */
export function StoreFramePage() {
  const frame: StoreFrame = useLoaderData<typeof storeFrameLoader>();
  return <Outlet context={frame} />;
}
