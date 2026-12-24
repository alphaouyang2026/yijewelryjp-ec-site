import { useOutletContext } from 'react-router';
import type { StoreInfo } from '../../../api';

/**
 * What the store's frame (StoreFramePage) gives the store page inside it, for
 * the page's StoreLayout: how many the cart holds (every line's quantity
 * summed), and what the store settings say. Each is null when it is not known.
 */
export type StoreFrame = { cartQuantity: number | null; store: StoreInfo | null };

const NOTHING_KNOWN: StoreFrame = { cartQuantity: null, store: null };

/** The frame's data; nothing is known on the frame's own error page, which is shown outside the frame. */
export function useStoreFrame(): StoreFrame {
  return useOutletContext<StoreFrame | undefined>() ?? NOTHING_KNOWN;
}
