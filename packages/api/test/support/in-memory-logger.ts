import { consoleLogger } from '../../src/platform/console-logger';
import type { Logger } from '../../src/shared-kernel/logger';

/** A line of the log, as Lambda's JSON log format would write it (without the time and the request ID). */
export type LogLine = { level: 'INFO' | 'WARN' | 'ERROR'; message: { event: string; [field: string]: unknown } };

export type InMemoryLogger = Logger & {
  /** Every line logged, oldest first. */
  readonly lines: LogLine[];
  /** The fields of each line of `event`, oldest first. */
  fieldsOf(event: string): Record<string, unknown>[];
  /** The events logged about the order `orderId`, oldest first. */
  eventsOf(orderId: string): string[];
};

/** The production Logger, writing to memory: tests see exactly what would reach CloudWatch. */
export function createInMemoryLogger(): InMemoryLogger {
  const lines: LogLine[] = [];
  const write = (level: LogLine['level']) => (message: unknown) => {
    lines.push({ level, message: JSON.parse(JSON.stringify(message)) as LogLine['message'] });
  };
  return {
    ...consoleLogger({ info: write('INFO'), warn: write('WARN'), error: write('ERROR') }),
    lines,
    fieldsOf: (event) =>
      lines
        .filter((line) => line.message.event === event)
        .map(({ message }) => Object.fromEntries(Object.entries(message).filter(([field]) => field !== 'event'))),
    eventsOf: (orderId) => lines.filter((line) => line.message.orderId === orderId).map((line) => line.message.event),
  };
}
