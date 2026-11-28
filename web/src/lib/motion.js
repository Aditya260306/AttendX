export const springSnappy = { type: 'spring', stiffness: 500, damping: 30, mass: 0.5 };
export const springSoft = { type: 'spring', stiffness: 260, damping: 28, mass: 0.6 };
export const springLazy = { type: 'spring', stiffness: 160, damping: 22, mass: 0.8 };

export const fadeUp = {
  hidden: { opacity: 0, y: 14 },
  show: { opacity: 1, y: 0, transition: springSoft },
};

export const staggerContainer = (stagger = 0.06, delay = 0) => ({
  hidden: {},
  show: {
    transition: { staggerChildren: stagger, delayChildren: delay },
  },
});

export const listItem = {
  hidden: { opacity: 0, x: -6 },
  show: { opacity: 1, x: 0, transition: springSoft },
};
