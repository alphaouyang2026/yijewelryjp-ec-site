import type { LogFields, Logger } from '../shared-kernel/logger';

/** Where log lines go: one object a line. */
export type LogOutput = Pick<Console, 'info' | 'warn' | 'error'>;

/**
 * The Logger on the console. Given a single object, Lambda's JSON log format
 * writes it as the line's `message`, with the time, the level and the request
 * ID beside it, so each field can be searched (`message.orderId`).
 */
export function consoleLogger(output: LogOutput = console): Logger {
  return {
    info: (event, fields) => output.info(line(event, fields)),
    warn: (event, fields) => output.warn(line(event, fields)),
    error: (event, fields) => output.error(line(event, fields)),
  };
}

function line(event: string, { error, ...fields }: LogFields = {}) {
  const texts = Object.entries(fields).map(([field, value]) => [field, withoutEmails(value)]);
  return { event, ...Object.fromEntries(texts), ...(error === undefined ? {} : { error: safeError(error) }) };
}

/** How many causes of an error are followed. */
const MAX_CAUSES = 5;

/**
 * The parts of an error that help find its cause. Its other properties are
 * left out: SDK errors carry whole responses, which may have the customer's details.
 */
function safeError(error: unknown, causesLeft = MAX_CAUSES): Record<string, unknown> {
  if (typeof error !== 'object' || error === null) return { message: withoutEmails(String(error)) };
  const { name, message, stack, code, type, statusCode, requestId, cause } = error as Record<string, unknown>;
  const parts = Object.entries({ name, message, stack, code, type, statusCode, requestId })
    .filter(([, value]) => typeof value === 'string' || typeof value === 'number')
    .map(([part, value]) => [part, withoutEmails(value)]);
  return {
    ...Object.fromEntries(parts),
    ...(cause === undefined || cause === null || causesLeft === 0 ? {} : { cause: safeError(cause, causesLeft - 1) }),
  };
}

// The domain ends in letters, so a package's version in a stack trace (hono@4.13.12) stays.
const EMAIL = /[\p{L}\p{N}._%+-]{1,64}@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.\p{L}{2,}/gu;

/** `value` with every email address in it, if it is text, replaced: SES names the recipient it refused. */
function withoutEmails(value: unknown): unknown {
  return typeof value === 'string' ? value.replace(EMAIL, '[email]') : value;
}
