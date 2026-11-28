import { forwardRef } from 'react';
import { Icon as BsiplIcon } from './Icon';

// BSIPL buttons: one blue primary per view, white secondary, quiet ghost.
const VARIANTS = {
  primary: 'bg-brand text-white hover:bg-brand-hover [--icon-fill:rgba(255,255,255,0.25)]',
  secondary: 'bg-surface text-text border border-border-strong hover:bg-hover active:bg-pressed',
  ghost: 'text-text-secondary hover:bg-hover hover:text-text',
  accent: 'bg-brand text-white hover:bg-brand-hover [--icon-fill:rgba(255,255,255,0.25)]',
  danger: 'bg-danger text-white hover:brightness-95 [--icon-fill:rgba(255,255,255,0.25)]',
};

const SIZES = {
  sm: 'h-7 px-2.5 text-body gap-1.5',
  md: 'h-8 px-3 text-body gap-1.5',
};

/** `icon` is a BSIPL icon name ("refresh") or, for older code, a lucide component. */
function ButtonIcon({ icon, size }) {
  if (!icon) return null;
  if (typeof icon === 'string') return <BsiplIcon name={icon} size={size} />;
  const Lucide = icon;
  return <Lucide size={size - 2} strokeWidth={1.75} />;
}

export const Button = forwardRef(function Button(
  { children, variant = 'secondary', size = 'md', icon, className = '', type = 'button', ...props },
  ref
) {
  return (
    <button
      ref={ref}
      type={type}
      className={`inline-flex items-center justify-center rounded-control font-medium whitespace-nowrap transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${VARIANTS[variant] || VARIANTS.secondary} ${SIZES[size]} ${className}`}
      {...props}
    >
      <ButtonIcon icon={icon} size={16} />
      {children}
    </button>
  );
});

export const IconButton = forwardRef(function IconButton(
  { icon, className = '', size = 28, type = 'button', ...props },
  ref
) {
  return (
    <button
      ref={ref}
      type={type}
      className={`inline-flex items-center justify-center rounded-control text-text-secondary hover:bg-hover hover:text-text transition-colors disabled:opacity-40 ${className}`}
      style={{ width: size, height: size }}
      {...props}
    >
      <ButtonIcon icon={icon} size={16} />
    </button>
  );
});
