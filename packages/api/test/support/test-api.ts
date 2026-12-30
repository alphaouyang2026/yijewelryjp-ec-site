import { randomUUID } from 'node:crypto';
import type { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { S3Client } from '@aws-sdk/client-s3';
import { Hono } from 'hono';
import { hc } from 'hono/client';
import { setCookie } from 'hono/cookie';
import { CookieJar } from 'tough-cookie';
import { afterAll, beforeAll, beforeEach } from 'vitest';
import * as z from 'zod';
import { createApp, type AppDeps } from '../../src/app';
import { createSite } from '../../src/site';
import { s3PhotoStorage } from '../../src/catalog/infrastructure/s3-photo-storage';
import { dynamoDbAdapters } from '../../src/dynamodb-adapters';
import { signedCookies, type SignedCookies } from '../../src/interface/signed-cookies';
import { orderPageUrls } from '../../src/ordering/infrastructure/order-page-urls';
import { createTable, deleteTable, localDynamoClient } from '../../src/platform/dynamodb-local';
import { yen } from '../../src/shared-kernel/money';
import type { StartUnitOfWork } from '../../src/shared-kernel/unit-of-work';
import type { ShippingRates } from '../../src/store/domain/store-settings';
import { catalogSeed } from './catalog-seed';
import type { Owner } from '../../src/identity/domain/owner';
import { createInMemoryAdminIdentity } from './in-memory-admin-identity';
import { createInMemoryLogger } from './in-memory-logger';
import { createInMemoryMailer } from './in-memory-mailer';
import { createInMemoryPayments } from './in-memory-payments';
import { createTestClock } from './test-clock';

// Requests never leave the process; the origin only gives cookies a domain to live on.
export const ORIGIN = 'https://shop.test';

const TEST_COOKIE_SECRET = 'test-cookie-secret';

/**
 * The bucket test upload forms are for. Signing a form is computed locally,
 * so tests use the production adapter with made-up credentials; nothing is
 * uploaded, and the bucket need not exist.
 */
export const TEST_PHOTO_BUCKET = 'yijewelry-test-photos';
export const TEST_PHOTO_CREDENTIALS = { accessKeyId: 'test-access-key', secretAccessKey: 'test-secret-key' };

/** The test API's shipping rates until a test saves the store settings: ¥800, free from ¥20,000. */
export const TEST_SHIPPING_RATES: ShippingRates = { fee: yen(800), freeShippingThreshold: yen(20_000) };

/** Where the test API sends the owner's notices. */
export const TEST_OWNER_NOTIFICATION_EMAIL = 'orders@yijewelry.test';

/** The frontend's index.html as a build leaves it, cut down to what matters here. */
const TEST_HTML_SHELL = `<!doctype html>
<html lang="ja">
  <head>
    <title>Y&amp;I Jewelry</title>
    <meta property="og:image" content="/assets/logo-abc123.jpg" />
    <script type="module" src="/assets/index-abc123.js"></script>
  </head>
  <body><div id="root"></div></body>
</html>`;

// Every test starts at this instant unless it sets the clock itself.
const DEFAULT_NOW = new Date('2026-01-01T00:00:00+09:00');

/**
 * Routes that exist only in tests, under /api/_test. POST /cookie sets a
 * cookie and GET /cookie answers with the Cookie header the request carried,
 * so tests can check the test client itself. POST /session-cookie sets the
 * session cookie to the JSON body, signed with the session cookie's key
 * whatever its shape, as only someone with the signing secret could.
 * POST /cart-cookie does the same for the cart cookie.
 */
function testOnlyRoutes(cookies: SignedCookies) {
  const anySessionCookie = cookies.cookie('yi_admin_session', z.unknown());
  const anyCartCookie = cookies.cookie('yi_cart', z.unknown());
  return new Hono()
    .post('/cookie', (c) => {
      setCookie(c, 'probe', 'set-by-api');
      return c.body(null, 204);
    })
    .get('/cookie', (c) => c.json({ cookie: c.req.header('cookie') ?? null }, 200))
    .post('/session-cookie', async (c) => {
      await anySessionCookie.write(c, await c.req.json(), 60);
      return c.body(null, 204);
    })
    .post('/cart-cookie', async (c) => {
      await anyCartCookie.write(c, await c.req.json(), 60);
      return c.body(null, 204);
    });
}

function createTestApp(deps: AppDeps) {
  return createApp(deps).route('/_test', testOnlyRoutes(deps.signedCookies));
}

type TestApp = ReturnType<typeof createTestApp>;

/**
 * What happens to the next unit of work the API commits: its commit fails
 * before anything is written (`fails`); it is committed, but the database's
 * answer is lost (`answer_lost`); or something happens just before it is
 * committed (a function, say a payment event delivered at that moment).
 */
export type CommitFault = 'fails' | 'answer_lost' | (() => unknown);

/**
 * Units of work on the table, whose commits fail as `faults` says, in turn
 * (the real units are kept: repositories add their writes only to them).
 */
function faultyUnitsOfWork(start: StartUnitOfWork, faults: CommitFault[]): StartUnitOfWork {
  return () => {
    const unit = start();
    const commit = unit.commit.bind(unit);
    unit.commit = async () => {
      const fault = faults.shift();
      if (fault === 'fails') throw new Error('The database is unavailable');
      if (typeof fault === 'function') await fault();
      const committed = await commit();
      if (fault === 'answer_lost') throw new Error('The database’s answer was lost');
      return committed;
    };
    return unit;
  };
}

/** The commands that write to the table, as the client's middleware names them. */
const WRITE_COMMANDS = ['PutItemCommand', 'UpdateItemCommand', 'DeleteItemCommand', 'TransactWriteItemsCommand'];

/**
 * Makes the client's next writes throw the errors in `errors`, in turn, in
 * place of reaching the database: for errors DynamoDB Local cannot be made to
 * give, such as a conflict with another transaction.
 */
function failWrites(client: DynamoDBClient, errors: Error[]) {
  client.middlewareStack.add(
    (next, context) => async (args) => {
      const error = WRITE_COMMANDS.includes(context.commandName ?? '') ? errors.shift() : undefined;
      if (error) throw error;
      return next(args);
    },
    { step: 'initialize' },
  );
}

/**
 * Builds the API the way its entry points do, with test adapters, for the
 * enclosing test file (or describe block): the DynamoDB adapters on a fresh
 * DynamoDB Local table, created before its tests and deleted after (its
 * units of work failing when a test asks: `failNextCommits`, and its writes:
 * `failNextWrites`), and a
 * clock the tests control, an in-memory identity provider owners sign in
 * with, S3 upload forms for a test bucket, shipping rates of
 * TEST_SHIPPING_RATES until a test saves the store settings (support/store-settings.ts),
 * an in-memory payment service whose
 * sessions tests can read, and an in-memory mail service whose outbox they
 * can, and the API's log, which they can read. The test-only routes are mounted too, and `seed` puts data the API
 * cannot create yet into the table.
 */
export function useTestApi({ withTable = true, indexed = true }: { withTable?: boolean; indexed?: boolean } = {}) {
  const db = { client: localDynamoClient(), tableName: `test-${randomUUID()}` };
  const clock = createTestClock(DEFAULT_NOW);
  const adminIdentity = createInMemoryAdminIdentity();
  const payments = createInMemoryPayments();
  const mailer = createInMemoryMailer();
  const logger = createInMemoryLogger();
  const adapters = dynamoDbAdapters(db);
  const commitFaults: CommitFault[] = [];
  const writeErrors: Error[] = [];
  failWrites(db.client, writeErrors);
  const deps: AppDeps = {
    ...adapters,
    startUnitOfWork: faultyUnitsOfWork(adapters.startUnitOfWork, commitFaults),
    photoStorage: s3PhotoStorage({
      client: new S3Client({ region: 'ap-northeast-1', credentials: TEST_PHOTO_CREDENTIALS }),
      bucket: TEST_PHOTO_BUCKET,
    }),
    clock,
    logger,
    adminIdentity,
    signedCookies: signedCookies(TEST_COOKIE_SECRET),
    storeConfig: {
      defaultShippingRates: TEST_SHIPPING_RATES,
      ownerNotificationEmail: TEST_OWNER_NOTIFICATION_EMAIL,
    },
    payments,
    orderPageUrls: orderPageUrls(ORIGIN),
    mailer,
  };
  const app = createTestApp(deps);
  const site = createSite({ ...deps, site: { url: ORIGIN, indexed }, shellHtml: TEST_HTML_SHELL });

  beforeAll(async () => {
    if (withTable) await createTable(db);
  });

  afterAll(async () => {
    if (withTable) await deleteTable(db);
    db.client.destroy();
  });

  beforeEach(() => {
    clock.set(DEFAULT_NOW);
    mailer.outbox.length = 0;
    logger.lines.length = 0;
    commitFaults.length = 0;
    writeErrors.length = 0;
  });

  return {
    clock,
    seed: { catalog: catalogSeed(db) },
    /** The identity provider owners sign in with. */
    identity: adminIdentity,
    /** The payment service, with the checkout sessions the API created. */
    payments,
    /** The mail service, with the emails the API sent. */
    mailer,
    /** What the API logged, as production writes it. */
    logger,
    /** What happens to the next units of work the API commits, in turn; any after them commit as usual. */
    failNextCommits(...faults: CommitFault[]) {
      commitFaults.push(...faults);
    },
    /** The errors the next writes to the table throw, in turn; any after them reach the database. */
    failNextWrites(...errors: Error[]) {
      writeErrors.push(...errors);
    },
    /** A new client with its own cookie jar, like a fresh browser. */
    client,
    /** Every route the API has (method and path, once each), for tests that walk a group of routes. */
    routes: [...new Set(app.routes.map(({ method, path }) => `${method} ${path}`))].map((route) => {
      const [method = '', path = ''] = route.split(' ');
      return { method, path };
    }),
    /** A request to `path` with no cookies other than those in `init`, for routes the typed client cannot name. */
    request(path: string, init?: RequestInit) {
      return app.request(`${ORIGIN}${path}`, init);
    },
    /** A request for one of the site's pages, as a crawler makes it (the API is there too, at /api). */
    page(path: string) {
      return site.request(`${ORIGIN}${path}`);
    },
    /**
     * Signs `owner` in on `client`, as a browser goes through the admin's
     * sign-in: from the API's sign-in route to the provider, then back to the
     * API's callback with the provider's code. Returns the callback's response.
     */
    async signIn(client: TestClient, owner: Owner = DEFAULT_OWNER) {
      const start = await client.api.admin.auth['sign-in'].$get({ query: { locale: 'ja', returnTo: '/admin' } });
      const state = new URL(start.headers.get('location') ?? '').searchParams.get('state') ?? '';
      const code = adminIdentity.issueCode(owner);
      return client.api.admin.auth.callback.$get({ query: { code, state } });
    },
    /**
     * A new client signed in as an owner, and the headers its data-changing
     * admin requests send: the session's CSRF token, as the admin sends it.
     */
    async owner() {
      const ownerClient = client();
      await this.signIn(ownerClient);
      const session = await ownerClient.api.admin.session.$get();
      if (session.status !== 200) throw new Error(`Expected a session, got ${session.status}`);
      const headers = { 'X-CSRF-Token': (await session.json()).csrfToken };
      return { client: ownerClient, headers };
    },
  };

  function client() {
    return hc<TestApp>(ORIGIN, { fetch: fetchWithCookies(app, new CookieJar()) });
  }
}

type TestClient = ReturnType<typeof hc<TestApp>>;

const DEFAULT_OWNER: Owner = { id: 'owner-1', email: 'owner@yijewelry.test' };

function fetchWithCookies(app: TestApp, jar: CookieJar): typeof fetch {
  return async (input, init) => {
    const request = new Request(input, init);
    const cookie = await jar.getCookieString(request.url);
    if (cookie) request.headers.set('cookie', cookie);

    const response = await app.request(request);

    for (const setCookie of response.headers.getSetCookie()) {
      await jar.setCookie(setCookie, request.url);
    }
    return response;
  };
}
