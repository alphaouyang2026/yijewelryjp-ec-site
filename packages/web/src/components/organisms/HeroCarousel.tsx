import { useEffect, useRef, useState } from 'react';
import type { Category } from '../../api';
import { useMessages } from '../../i18n/useMessages';
import { paths, type PagePath } from '../../paths';
import { allItemsPicture, categoryPicture, type BannerPicture } from '../../pictures';
import { Button } from '../atoms/Button';
import { Icon } from '../atoms/Icon';
import { Label } from '../atoms/Label';
import { LocalizedLink } from '../atoms/LocalizedLink';
import { PictureBanner } from '../molecules/PictureBanner';
import styles from './HeroCarousel.module.css';

/** How long each slide shows before the next one comes. */
const SLIDE_MS = 6_000;
/** Without a scroll event for this long, the slides are at rest. */
const SCROLL_REST_MS = 150;
const MAX_SLIDES = 5;

type Slide = {
  key: string;
  picture: BannerPicture;
  label: string;
  title: string;
  intro: string | undefined;
  link: { to: PagePath; text: string };
};

/** The collection first, with the brand message; then the categories the site has pictures of, in the owner's order. */
function useSlides(categories: Category[]): Slide[] {
  const { home, productList } = useMessages();
  const intros: Partial<Record<string, string>> = productList.categoryIntros;
  const collection: Slide = {
    key: 'collection',
    picture: allItemsPicture,
    label: home.heroLabel,
    title: home.heroMessage,
    intro: home.heroIntro,
    link: { to: paths.products, text: home.heroCta },
  };
  const ofCategories = categories.flatMap(({ slug, name }): Slide[] => {
    const picture = categoryPicture(slug);
    if (!picture) return [];
    const link = { to: paths.category(slug), text: home.slideCta(name) };
    return [{ key: slug, picture, label: picture.label, title: name, intro: intros[slug], link }];
  });
  return [collection, ...ofCategories].slice(0, MAX_SLIDES);
}

/**
 * The home page's main visual: large pictures side by side, scrolled to the
 * next one every few seconds. Customers swipe them, choose one by its mark, or
 * stop them. They also wait while pointed at or focused, and never move by
 * themselves for customers who prefer reduced motion.
 */
export function HeroCarousel({ categories }: { categories: Category[] }) {
  const text = useMessages().home;
  const slides = useSlides(categories);
  const track = useRef<HTMLUListElement>(null);
  const resting = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [current, setCurrent] = useState(0);
  const [stopped, setStopped] = useState(prefersReducedMotion);
  const [waiting, setWaiting] = useState(false);
  const moving = slides.length > 1 && !stopped && !waiting;

  function show(index: number) {
    setCurrent(index);
    const element = track.current;
    element?.scrollTo?.({
      left: index * element.clientWidth,
      behavior: prefersReducedMotion() ? 'instant' : 'smooth',
    });
  }

  useEffect(() => {
    if (!moving) return;
    const timer = setTimeout(() => show((current + 1) % slides.length), SLIDE_MS);
    return () => clearTimeout(timer);
  }, [moving, current, slides.length]);

  /** Once a swipe has come to rest, the slide now in view is the current one. */
  function followScroll() {
    clearTimeout(resting.current);
    resting.current = setTimeout(() => {
      const element = track.current;
      if (element && element.clientWidth > 0) setCurrent(Math.round(element.scrollLeft / element.clientWidth));
    }, SCROLL_REST_MS);
  }

  return (
    <section
      aria-label={text.slides}
      className={styles.carousel}
      onPointerEnter={(event) => event.pointerType === 'mouse' && setWaiting(true)}
      onPointerLeave={() => setWaiting(false)}
      onFocus={(event) => event.target.matches(':focus-visible') && setWaiting(true)}
      onBlur={() => setWaiting(false)}
    >
      <ul ref={track} className={styles.track} onScroll={followScroll}>
        {slides.map((slide, index) => {
          const Title = index === 0 ? 'h1' : 'h2';
          return (
            // The slides out of view are out of reach of the keyboard and of assistive technology too.
            <li key={slide.key} className={styles.slide} inert={index !== current}>
              <PictureBanner picture={slide.picture.banner} ground={slide.picture.ground} size="tall" eager={index === 0}>
                <Label ground={slide.picture.ground}>{slide.label}</Label>
                <Title className={styles.title}>{slide.title}</Title>
                {slide.intro && <p className={styles.intro}>{slide.intro}</p>}
                <LocalizedLink
                  to={slide.link.to}
                  variant={slide.picture.ground === 'dark' ? 'buttonGold' : 'buttonPrimary'}
                >
                  {slide.link.text}
                </LocalizedLink>
              </PictureBanner>
            </li>
          );
        })}
      </ul>
      {slides.length > 1 && (
        <div className={styles.controls}>
          {slides.map((slide, index) => (
            <button
              key={slide.key}
              type="button"
              aria-label={text.showSlide(index + 1)}
              aria-current={index === current ? 'true' : undefined}
              className={styles.mark}
              onClick={() => show(index)}
            />
          ))}
          <Button
            variant="icon"
            aria-label={stopped ? text.startSlides : text.stopSlides}
            onClick={() => setStopped(!stopped)}
          >
            <Icon name={stopped ? 'play' : 'pause'} />
          </Button>
        </div>
      )}
    </section>
  );
}

function prefersReducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}
