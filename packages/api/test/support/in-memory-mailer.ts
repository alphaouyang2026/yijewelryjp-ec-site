import type { Email, Mailer } from '../../src/ordering/domain/mailer';

export type InMemoryMailer = Mailer & {
  /** Every email sent, oldest first. */
  readonly outbox: Email[];
  /** The mail service fails the next email (to `to`, if given), as when SES is down. */
  failNextSend(which?: { to?: string }): void;
  /** While the next email is sent, `act` happens (say, the payment service reports a refund). */
  whileSendingNext(act: () => unknown): void;
};

/** The Mailer tests use: it keeps what the API sends in an outbox, and delivers nothing. */
export function createInMemoryMailer(): InMemoryMailer {
  const outbox: Email[] = [];
  let failNext: { to?: string } | undefined;
  let meanwhile: (() => unknown) | undefined;
  return {
    outbox,
    async send(email) {
      if (failNext && (failNext.to === undefined || failNext.to === email.to)) {
        failNext = undefined;
        // SES names the recipient it refuses.
        throw new Error(`The mail service refused to send to ${email.to}`);
      }
      outbox.push(email);
      const act = meanwhile;
      meanwhile = undefined;
      await act?.();
    },
    failNextSend(which = {}) {
      failNext = which;
    },
    whileSendingNext(act) {
      meanwhile = act;
    },
  };
}
