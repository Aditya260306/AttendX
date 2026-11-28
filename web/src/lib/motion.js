// Motion presets — subtle, quick springs. Everything respects "reduce motion" in Windows
// (MotionConfig reducedMotion="user" in main.jsx + the CSS media query in index.css).

/** Menus, popovers, small things that pop in — a touch of bounce. */
export const springSnappy = { type: 'spring', stiffness: 520, damping: 30, mass: 0.5 };
/** Dialogs, pages, panels. */
export const springSoft = { type: 'spring', stiffness: 300, damping: 30, mass: 0.7 };
/** Indicators that slide between items (tab underline, nav highlight) — visibly springy. */
export const springBouncy = { type: 'spring', stiffness: 460, damping: 26, mass: 0.6 };
export const springLazy = { type: 'spring', stiffness: 180, damping: 24, mass: 0.8 };

export const fadeUp = {
  hidden: { opacity: 0, y: 8 },
  show: { opacity: 1, y: 0, transition: springSoft },
};

export const staggerContainer = (stagger = 0.04, delay = 0) => ({
  hidden: {},
  show: { transition: { staggerChildren: stagger, delayChildren: delay } },
});

export const listItem = {
  hidden: { opacity: 0, x: -6 },
  show: { opacity: 1, x: 0, transition: springSoft },
};

/** Floating surfaces (menus, popovers): grow from their anchor with a small overshoot. */
export const popIn = {
  initial: { opacity: 0, scale: 0.94, y: -4 },
  animate: { opacity: 1, scale: 1, y: 0, transition: springSnappy },
  exit: { opacity: 0, scale: 0.97, y: -2, transition: { duration: 0.12 } },
};

/** CSS stagger delay for list rows (capped so long lists don't wait). */
export const rowDelay = (i, step = 18, max = 14) => ({ animationDelay: `${Math.min(i, max) * step}ms` });
