/**
 * What a log line says besides its event: IDs, statuses, amounts and kinds,
 * never the customer's details (name, address, phone, email), a request's
 * body or query string, or a checkout token. `error` may be anything thrown;
 * the implementation writes only its safe parts.
 */
export type LogFields = {
  /** The order the event is about, whenever there is one: logs are searched by it. */
  readonly orderId?: string;
  readonly error?: unknown;
  readonly [field: string]: unknown;
};

/**
 * The API's log. `event` is a fixed snake_case name with nothing filled in,
 * so logs can be searched, and metrics counted, by it. Entry points inject the
 * implementation (platform/console-logger.ts).
 */
export interface Logger {
  info(event: string, fields?: LogFields): void;
  /** Something unexpected the API coped with. */
  warn(event: string, fields?: LogFields): void;
  /** Something failed. */
  error(event: string, fields?: LogFields): void;
}
