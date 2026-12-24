import type { Tokushoho } from '../../api';
import { EmailLink } from '../atoms/EmailLink';
import styles from './TokushohoTable.module.css';

/** The items of the tokushoho notice, in Japanese whatever the page's locale. The contact email is a link. */
export function TokushohoTable({ items }: { items: Tokushoho['items'] }) {
  return (
    <table lang="ja" className={styles.table}>
      <tbody>
        {items.map(({ item, heading, text }) => (
          <tr key={item} className={styles.row}>
            <th scope="row" className={styles.heading}>
              {heading}
            </th>
            <td className={styles.text}>{item === 'contactEmail' ? <EmailLink email={text} variant="text" /> : text}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
