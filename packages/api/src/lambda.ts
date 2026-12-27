// AWS Lambda entry point for requests from API Gateway HTTP API (payload format 2.0).
import { readFileSync } from 'node:fs';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { S3Client } from '@aws-sdk/client-s3';
import { SecretsManagerClient } from '@aws-sdk/client-secrets-manager';
import { SESv2Client } from '@aws-sdk/client-sesv2';
import { handle } from 'hono/aws-lambda';
import { s3PhotoStorage } from './catalog/infrastructure/s3-photo-storage';
import { dynamoDbAdapters } from './dynamodb-adapters';
import { adminReturnUrls } from './identity/infrastructure/admin-urls';
import { cognitoAdminIdentity } from './identity/infrastructure/cognito-admin-identity';
import { signedCookies } from './interface/signed-cookies';
import { orderPageUrls } from './ordering/infrastructure/order-page-urls';
import { sesMailer } from './ordering/infrastructure/ses-mailer';
import { stripePayments } from './ordering/infrastructure/stripe-payments';
import { unsentMailer } from './ordering/infrastructure/unsent-mailer';
import { consoleLogger } from './platform/console-logger';
import { readSecretString } from './platform/secrets-manager';
import { systemClock } from './shared-kernel/clock';
import { createSite } from './site';
import { storeConfigFromEnv } from './store/infrastructure/store-config-from-env';

// Set by packages/infra (lib/shop-stack.ts).
const env = requiredEnv(
  'TABLE_NAME',
  'PHOTO_BUCKET',
  'SITE_URL',
  'SITE_INDEXED',
  'COGNITO_DOMAIN_URL',
  'COGNITO_USER_POOL_ID',
  'COGNITO_CLIENT_ID',
  'COGNITO_CLIENT_SECRET_ARN',
  'SESSION_SECRET_ARN',
  'STRIPE_SECRET_KEY_ARN',
  'STRIPE_WEBHOOK_SECRET_ARN',
);

// Secrets are read once, when the Lambda instance starts.
const secrets = new SecretsManagerClient({});
const [clientSecret, sessionSecret, stripeSecretKey, stripeWebhookSecret] = await Promise.all([
  readSecretString(secrets, env.COGNITO_CLIENT_SECRET_ARN),
  readSecretString(secrets, env.SESSION_SECRET_ARN),
  readSecretString(secrets, env.STRIPE_SECRET_KEY_ARN),
  readSecretString(secrets, env.STRIPE_WEBHOOK_SECRET_ARN),
]);

// The stack sets OWNER_NOTIFICATION_EMAIL from the stage's, if any. SHIPPING_FEE_YEN and
// FREE_SHIPPING_THRESHOLD_YEN may set the shipping rates until the owner saves some; the stack sets neither.
const storeConfig = storeConfigFromEnv(process.env);

const logger = consoleLogger();

const app = createSite({
  ...dynamoDbAdapters({ client: new DynamoDBClient({}), tableName: env.TABLE_NAME }),
  // Upload forms are signed with the function's own credentials, which may put photos into the bucket.
  photoStorage: s3PhotoStorage({ client: new S3Client({}), bucket: env.PHOTO_BUCKET }),
  clock: systemClock,
  logger,
  adminIdentity: cognitoAdminIdentity({
    domainUrl: env.COGNITO_DOMAIN_URL,
    userPoolId: env.COGNITO_USER_POOL_ID,
    clientId: env.COGNITO_CLIENT_ID,
    clientSecret,
    returnUrls: adminReturnUrls(env.SITE_URL),
    logger,
  }),
  signedCookies: signedCookies(sessionSecret),
  storeConfig,
  // The owner puts the account's secret key and the webhook's signing secret in the secrets: test mode on staging (README).
  payments: stripePayments({ secretKey: stripeSecretKey, webhookSecret: stripeWebhookSecret, logger }),
  orderPageUrls: orderPageUrls(env.SITE_URL),
  // MAIL_FROM is set when the stage has a domain, whose SES identity the stack creates; without one, nothing can be sent.
  mailer: process.env.MAIL_FROM
    ? sesMailer(new SESv2Client({}), { from: process.env.MAIL_FROM, replyTo: storeConfig.ownerNotificationEmail })
    : unsentMailer(logger),
  site: { url: env.SITE_URL, indexed: env.SITE_INDEXED === 'true' },
  // The stack puts the frontend's index.html beside this bundle.
  shellHtml: readFileSync(new URL('./index.html', import.meta.url), 'utf8'),
});

export const handler = handle(app);

function requiredEnv<Name extends string>(...names: Name[]): Record<Name, string> {
  const values = {} as Record<Name, string>;
  for (const name of names) {
    const value = process.env[name];
    if (!value) throw new Error(`${name} must be set`);
    values[name] = value;
  }
  return values;
}
