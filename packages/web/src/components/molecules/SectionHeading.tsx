import { Label } from '../atoms/Label';
import styles from './SectionHeading.module.css';

/**
 * A section's heading: the title, then its English label (left out where the
 * title is the label's own words, as on an English page). `id` lets the
 * section name itself after the title; `level` is 1 when the heading titles
 * the whole page.
 */
export function SectionHeading({
  label,
  title,
  id,
  level = 2,
  ground = 'light',
}: {
  label: string;
  title: string;
  id?: string;
  level?: 1 | 2;
  ground?: 'dark' | 'light';
}) {
  const Heading = level === 1 ? 'h1' : 'h2';
  return (
    <div className={[styles.heading, styles[ground]].join(' ')}>
      <Heading id={id} className={styles.title}>
        {title}
      </Heading>
      {label.toLowerCase() !== title.toLowerCase() && <Label ground={ground}>{label}</Label>}
    </div>
  );
}
