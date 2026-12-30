import { useMessages } from '../../i18n/useMessages';
import { Button } from '../atoms/Button';
import { Notice } from '../atoms/Notice';
import type { ChangeNotice, ChangeProblem } from '../../adminChanges';

/**
 * How the owner's last change on an admin page ended: `doneText` says what
 * was done, `staleText` that someone changed the data since it was loaded,
 * and `problemText` what the page says of any other problem in its own words
 * (say, of a refund still processing). After a conflict it offers to load the
 * latest (`onReload`).
 */
export function AdminChangeNotice<Done extends string>({
  notice,
  doneText,
  staleText,
  problemText,
  onReload,
}: {
  notice: ChangeNotice<Done> | null;
  doneText: Record<Done, string>;
  staleText: string;
  problemText?: Partial<Record<ChangeProblem, string>>;
  onReload: () => void;
}) {
  const text = useMessages().admin;
  if (!notice) return null;
  const problems: Record<ChangeProblem, string> = {
    invalid: text.forms.invalid,
    failed: text.forms.failed,
    stale: staleText,
    invalidTransition: text.productActions.invalidTransition,
    categoryInUse: text.forms.failed,
    processing: text.forms.processing,
    refundRefused: text.forms.failed,
    ...problemText,
  };
  const conflict = notice.text === 'stale' || notice.text === 'invalidTransition';
  return (
    <Notice tone={notice.tone}>
      <span>{notice.tone === 'done' ? doneText[notice.text] : problems[notice.text]}</span>
      {conflict && (
        <Button variant="secondary" onClick={onReload}>
          {text.forms.reload}
        </Button>
      )}
    </Notice>
  );
}
