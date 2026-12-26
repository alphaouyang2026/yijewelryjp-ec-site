import type { Logger } from '../../shared-kernel/logger';
import type { Mailer } from '../domain/mailer';

/**
 * Mail that goes nowhere, for a deployment without a domain to send from: it
 * only logs that an email was not sent, neither its content nor its recipient.
 */
export function unsentMailer(logger: Logger): Mailer {
  return {
    async send() {
      logger.warn('email_not_sent', { why: 'the deployment has no domain to send from' });
    },
  };
}
