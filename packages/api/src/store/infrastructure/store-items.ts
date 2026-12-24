import { ConditionalCheckFailedException } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import { withoutUndefined, type Database } from '../../platform/dynamodb';

// The store's items: all in partition STORE, one for the settings and one for
// each policy page (docs/adr/0013-store-settings-and-policy-pages.md). Each
// is written whole, on the condition that it is still at the version read.

const PARTITION = 'STORE';

/** What every store item has besides its content. */
type StoreItem = { pk: typeof PARTITION; sk: string; version: number };

/** The item `sk`, as of every write before this read; undefined if it was never written. */
export async function findStoreItem<Content>(db: Database, sk: string): Promise<(StoreItem & Content) | undefined> {
  const { Item } = await DynamoDBDocumentClient.from(db.client).send(
    new GetCommand({ TableName: db.tableName, Key: { pk: PARTITION, sk }, ConsistentRead: true }),
  );
  return Item as (StoreItem & Content) | undefined;
}

/**
 * Writes the item `sk` with `content` at the version after `read` (0: not
 * written yet), and returns that version; 'stale' if it is no longer at `read`.
 */
export async function putStoreItem(
  db: Database,
  sk: string,
  content: object,
  read: number,
): Promise<number | 'stale'> {
  const version = read + 1;
  try {
    await DynamoDBDocumentClient.from(db.client).send(
      new PutCommand({
        TableName: db.tableName,
        Item: withoutUndefined({ ...content, pk: PARTITION, sk, version }),
        ...(read === 0
          ? { ConditionExpression: 'attribute_not_exists(pk)' }
          : { ConditionExpression: 'version = :read', ExpressionAttributeValues: { ':read': read } }),
      }),
    );
    return version;
  } catch (error) {
    if (error instanceof ConditionalCheckFailedException) return 'stale';
    throw error;
  }
}
