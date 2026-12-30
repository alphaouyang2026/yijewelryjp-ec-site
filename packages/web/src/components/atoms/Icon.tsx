import styles from './Icon.module.css';

/** Each icon's path data, on a 24 × 24 grid. Icon.module.css sets their size and stroke. */
const icons = {
  bag: ['M5 8h14l-1.2 13H6.2L5 8z', 'M9 8V6.5a3 3 0 0 1 6 0V8'],
  truck: [
    'M2.5 6.5h11v10h-11z',
    'M13.5 10h4l3.5 3.5v3h-7.5',
    'M5 17.5a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0 -3 0',
    'M15.5 17.5a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0 -3 0',
  ],
  lock: ['M5 10.5h14v10H5z', 'M8 10.5V8a4 4 0 0 1 8 0v2.5'],
  mail: ['M3 5.5h18v13H3z', 'M3 6.5l9 7 9-7'],
  minus: ['M6 12h12'],
  plus: ['M6 12h12', 'M12 6v12'],
  arrow: ['M2 12h20', 'M17.5 7.8L22 12l-4.5 4.2'],
  chevron: ['M5 9l7 7 7-7'],
  document: ['M5 3h14v18H5z', 'M8.5 8h7', 'M8.5 12h7', 'M8.5 16h4'],
  pause: ['M9 6v12', 'M15 6v12'],
  play: ['M8 5.5l10 6.5-10 6.5z'],
  close: ['M6.5 6.5l11 11', 'M17.5 6.5l-11 11'],
};

export type IconName = keyof typeof icons;

/** A decorative icon: hidden from assistive technology, so its link or button needs its own accessible name. */
export function Icon({ name }: { name: IconName }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={styles.icon}>
      {icons[name].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}
