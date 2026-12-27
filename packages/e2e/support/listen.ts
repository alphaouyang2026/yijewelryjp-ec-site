import { serve } from '@hono/node-server';

export type Server = {
  port: number;
  /** What answers the requests; until it is set, every one gets a 503. */
  answerWith(fetch: (request: Request) => Response | Promise<Response>): void;
  close(): Promise<void>;
};

/** An HTTP server on a free port, whose handler may need to know that port first. */
export async function listen(): Promise<Server> {
  let handler: (request: Request) => Response | Promise<Response> = () => new Response(null, { status: 503 });
  return new Promise((resolve) => {
    const server = serve({ fetch: (request) => handler(request), port: 0, hostname: '127.0.0.1' }, ({ port }) =>
      resolve({
        port,
        answerWith(fetch) {
          handler = fetch;
        },
        close: () =>
          new Promise((closed) => {
            server.close(() => closed());
            // The browser keeps connections open.
            if ('closeAllConnections' in server) server.closeAllConnections();
          }),
      }),
    );
  });
}
