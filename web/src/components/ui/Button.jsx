import { forwardRef } from 'react';

const VARIANTS = {
  primary: 'bg-ink text-paper',
  secondary: 'bg-transparent text-ink border border-[var(--color-hairline-strong)] hover:bg-[var(--color-hairline)]',
  ghost: 'text-ink-secondary hover:bg-[var(--color-hairline)] hover:text-ink',
  accent: 'bg-sage text-white',
};

const SIZES = {
  sm: 'h-8 px-3 text-[13px] gap-1.5',
  md: 'h-9 px-4 text-[13.5px] gap-2',
};

export const Button = forwardRef(function Button(
  { children, variant = 'secondary', size = 'md', icon: Icon, className = '', ...props },
  ref
) {
  return (
    <button
      ref={ref}
      className={`inline-flex items-center justify-center rounded-control font-medium disabled:opacity-40 disabled:cursor-not-allowed ${VARIANTS[variant]} ${SIZES[size]} ${className}`}
      {...props}
    >
      {Icon && <Icon size={15} strokeWidth={1.75} />}
      {children}
    </button>
  );
});

export const IconButton = forwardRef(function IconButton(
  { icon: Icon, className = '', size = 34, ...props },
  ref
) {
  return (
    <button
      ref={ref}
      className={`inline-flex items-center justify-center rounded-control text-ink-secondary hover:bg-[var(--color-hairline)] transition-colors disabled:opacity-40 ${className}`}
      style={{ width: size, height: size }}
      {...props}
    >
      <Icon size={16} strokeWidth={1.75} />
    </button>
  );
});
