import type { ErrorHandler } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { Logger } from '../shared-kernel/logger';

/** The order number in a path about an order (/api/orders/…, /api/admin/orders/…/shipment). */
const ORDER_IN_PATH = /\/orders\/(\d{14}-[0-9A-Z]{4})(?:\/|$)/;

/**
 * Answers a request that failed unexpectedly with a 500, and logs it: its
 * method and path, never its query string, which may carry a checkout token.
 * An HTTPException (say, a body that is not JSON) is an answer, not a failure.
 */
export function requestFailure(logger: Logger): ErrorHandler {
  return (error, c) => {
    if (error instanceof HTTPException) {
      const answer = error.getResponse();
      return c.newResponse(answer.body, answer);
    }
    const { method, path } = c.req;
    logger.error('request_failed', { method, path, orderId: ORDER_IN_PATH.exec(path)?.[1], error });
    return c.text('Internal Server Error', 500);
  };
}
