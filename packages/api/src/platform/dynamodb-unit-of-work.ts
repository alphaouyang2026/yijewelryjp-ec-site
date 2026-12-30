import {
  ConditionalCheckFailedException,
  TransactionCanceledException,
  TransactionConflictException,
} from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, TransactWriteCommand, type TransactWriteCommandInput } from '@aws-sdk/lib-dynamodb';
import type { StartUnitOfWork, UnitOfWork } from '../shared-kernel/unit-of-work';
import type { Database } from './dynamodb';

/** One write of a transaction, as the document client takes it (Put, Update, ConditionCheck or Delete). */
export type TransactionWrite = NonNullable<TransactWriteCommandInput['TransactItems']>[number];

/** A transaction holds at most this many writes (DynamoDB's limit for TransactWriteItems). */
const MAX_WRITES = 100;

/** A unit of work on the table: its writes, committed in one TransactWriteItems. */
class DynamoDbUnitOfWork implements UnitOfWork {
  readonly writes: TransactionWrite[] = [];

  constructor(private readonly db: Database) {}

  async commit(): Promise<'committed' | 'conflict'> {
    if (this.writes.length === 0) return 'committed';
    if (this.writes.length > MAX_WRITES) throw new Error(`A unit of work has at most ${MAX_WRITES} writes`);
    try {
      await DynamoDBDocumentClient.from(this.db.client).send(new TransactWriteCommand({ TransactItems: this.writes }));
      return 'committed';
    } catch (error) {
      if (isWriteConflict(error)) return 'conflict';
      throw error;
    }
  }
}

/** Units of work on the API's single table. */
export function dynamoDbUnitsOfWork(db: Database): StartUnitOfWork {
  return () => new DynamoDbUnitOfWork(db);
}

/**
 * Adds `write` to `unit`, which must have been started on the table; the
 * infrastructure layers of the contexts add their writes this way.
 */
export function addWrite(unit: UnitOfWork, write: TransactionWrite) {
  if (!(unit instanceof DynamoDbUnitOfWork)) throw new Error('The unit of work is not on the DynamoDB table');
  unit.writes.push(write);
}

/**
 * Whether a write, or a transaction of writes, was refused because a write's
 * condition failed, or because another transaction was writing one of its items
 * at that moment. A transaction cancelled for any other reason as well (a
 * ValidationError, throttling) is not a conflict: that error must surface.
 */
export function isWriteConflict(error: unknown): boolean {
  if (error instanceof ConditionalCheckFailedException || error instanceof TransactionConflictException) return true;
  if (!(error instanceof TransactionCanceledException)) return false;
  // One reason for each write of the transaction: 'None' for those not at fault.
  const codes = (error.CancellationReasons ?? []).map((reason) => reason.Code).filter((code) => code !== 'None');
  return codes.length > 0 && codes.every((code) => code === 'ConditionalCheckFailed' || code === 'TransactionConflict');
}
