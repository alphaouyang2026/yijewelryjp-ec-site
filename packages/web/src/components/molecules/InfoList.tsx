import { Icon, type IconName } from '../atoms/Icon';
import styles from './InfoList.module.css';

/** Something the customer should know: an icon, a title and a sentence or two. */
export type InfoItem = { icon: IconName; title: string; body: string };

/** What the customer should know, side by side; one below another on phones. */
export function InfoList({ items }: { items: InfoItem[] }) {
  return (
    <ul className={styles.items}>
      {items.map((item) => (
        <li key={item.icon} className={styles.item}>
          <span className={styles.icon}>
            <Icon name={item.icon} />
          </span>
          <div>
            <h2 className={styles.title}>{item.title}</h2>
            <p className={styles.body}>{item.body}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}
