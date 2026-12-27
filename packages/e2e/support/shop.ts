import { randomUUID } from 'node:crypto';
import { S3Client } from '@aws-sdk/client-s3';
import { Hono } from 'hono';
import Stripe from 'stripe';
import { s3PhotoStorage } from '../../api/src/catalog/infrastructure/s3-photo-storage';
import { dynamoDbAdapters } from '../../api/src/dynamodb-adapters';
import { adminReturnUrls } from '../../api/src/identity/infrastructure/admin-urls';
import { devAdminIdentity } from '../../api/src/identity/infrastructure/dev-admin-identity';
import { signedCookies } from '../../api/src/interface/signed-cookies';
import { LOCAL_PHOTO_BUCKET, LOCAL_PHOTO_CREDENTIALS, localPhotoBucket } from '../../api/src/local-photo-bucket';
import { orderPageUrls } from '../../api/src/ordering/infrastructure/order-page-urls';
import { stripePayments } from '../../api/src/ordering/infrastructure/stripe-payments';
import { createTable, deleteTable, localDynamoClient } from '../../api/src/platform/dynamodb-local';
import { systemClock } from '../../api/src/shared-kernel/clock';
import { createSite } from '../../api/src/site';
import { storeConfigFromEnv } from '../../api/src/store/infrastructure/store-config-from-env';
import { catalogSeed } from '../../api/test/support/catalog-seed';
import { createInMemoryLogger } from '../../api/test/support/in-memory-logger';
import { createInMemoryMailer } from '../../api/test/support/in-memory-mailer';
import { listen } from './listen';
import { builtFiles, shellHtml } from './site';
import { openStripe, STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET } from './stripe';

/** Where the shop sends the owner's notices, and who signs in to the admin. */
export const OWNER_EMAIL = 'owner@yijewelry.test';

/**
 * A whole shop of its own, on a free port: the frontend's production build,
 * and the API as Lambda runs it, on a new DynamoDB Local table. Only what the
 * store cannot run here is stood in for: Stripe (support/stripe.ts), SES
 * (the emails stay in `mail`), Cognito (owners are signed in at once) and S3
 * (the local photo bucket, which checks uploads as S3 does).
 */
export async function openShop() {
  const db = { client: localDynamoClient(), tableName: `e2e-${randomUUID()}` };
  const [server] = await Promise.all([listen(), createTable(db)]);
  const url = `http://localhost:${server.port}`;
  const stripe = await openStripe({ webhookUrl: `${url}/api/payment-events` });
  const mailer = createInMemoryMailer();
  const logger = createInMemoryLogger();

  const site = createSite({
    ...dynamoDbAdapters(db),
    photoStorage: s3PhotoStorage({
      client: new S3Client({
        region: 'ap-northeast-1',
        credentials: LOCAL_PHOTO_CREDENTIALS,
        endpoint: `${url}/local-s3`,
        forcePathStyle: true,
      }),
      bucket: LOCAL_PHOTO_BUCKET,
    }),
    clock: systemClock,
    logger,
    adminIdentity: devAdminIdentity({ owner: { id: 'owner', email: OWNER_EMAIL }, returnUrls: adminReturnUrls(url) }),
    signedCookies: signedCookies('e2e-cookie-secret'),
    storeConfig: storeConfigFromEnv({ OWNER_NOTIFICATION_EMAIL: OWNER_EMAIL }),
    payments: stripePayments({
      secretKey: STRIPE_SECRET_KEY,
      webhookSecret: STRIPE_WEBHOOK_SECRET,
      logger,
      httpClient: Stripe.createFetchHttpClient(stripe.fetch),
    }),
    orderPageUrls: orderPageUrls(url),
    mailer,
    site: { url, indexed: true },
    shellHtml: await shellHtml(),
  });
  server.answerWith(new Hono().route('/', localPhotoBucket()).route('/', builtFiles()).route('/', site).fetch);

  return {
    url,
    stripe,
    /** Puts catalog data straight into the table; tests of the admin make it there instead. */
    seed: catalogSeed(db),
    /** The emails sent to `to`, oldest first. */
    mail: (to: string) => mailer.outbox.filter((email) => email.to === to),
    /** The mail service refuses the next email to `to`. */
    failNextMail: (to: string) => mailer.failNextSend({ to }),
    /** What the API logged as errors. */
    errors: () => logger.lines.filter(({ level }) => level === 'ERROR').map(({ message }) => message),
    async close() {
      await Promise.all([server.close(), stripe.close()]);
      await deleteTable(db);
      db.client.destroy();
    },
  };
}

export type Shop = Awaited<ReturnType<typeof openShop>>;
