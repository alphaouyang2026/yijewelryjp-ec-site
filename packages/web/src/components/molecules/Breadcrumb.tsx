import { Fragment } from 'react';
import { useMessages } from '../../i18n/useMessages';
import { paths } from '../../paths';
import { LocalizedLink } from '../atoms/LocalizedLink';
import styles from './Breadcrumb.module.css';
import type { NavLinkItem } from './NavLinkList';

/** Where a page is in the shop: links from the home page down (`links`), then the page itself (`current`), if named. */
export function Breadcrumb({
  links = [],
  current,
  ground = 'light',
}: {
  links?: NavLinkItem[];
  current?: string;
  ground?: 'dark' | 'light';
}) {
  const text = useMessages().productPage;
  return (
    <nav aria-label={text.breadcrumb} className={[styles.breadcrumb, styles[ground]].join(' ')}>
      {[{ to: paths.home, text: text.home }, ...links].map((link, index) => (
        <Fragment key={link.to}>
          {index > 0 && <span aria-hidden="true">/</span>}
          <LocalizedLink to={link.to} variant={ground === 'dark' ? 'caption' : 'category'}>
            {link.text}
          </LocalizedLink>
        </Fragment>
      ))}
      {current !== undefined && (
        <>
          <span aria-hidden="true">/</span>
          <span aria-current="page">{current}</span>
        </>
      )}
    </nav>
  );
}
