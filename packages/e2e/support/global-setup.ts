import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { waitForDynamoDbLocal } from '../../api/src/platform/dynamodb-local';
import { WEB_DIST } from './site';

/** Says at once what is missing, rather than fail every test for it. */
export default async function globalSetup() {
  if (!existsSync(join(WEB_DIST, 'index.html'))) {
    throw new Error('The frontend build is missing. Run `npm run test:e2e` at the repository root, which builds it first.');
  }
  await waitForDynamoDbLocal();
}
