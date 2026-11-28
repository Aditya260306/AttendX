// Status tag with a dot (BSIPL "Tag" component): info · success · warning · danger · neutral
const TONES = {
  info: 'bg-info-bg text-info',
  success: 'bg-success-bg text-success',
  warning: 'bg-warning-bg text-warning',
  danger: 'bg-danger-bg text-danger',
  neutral: 'bg-pressed text-text-secondary',
  brand: 'bg-brand-subtle text-link',
};

export function Tag({ tone = 'neutral', dot = true, children, className = '' }) {
  return (
    <span className={`inline-flex items-center gap-[5px] h-5 pl-1.5 pr-2 rounded-[10px] text-body font-semibold whitespace-nowrap ${TONES[tone]} ${className}`}>
      {dot && <span className="size-1.5 rounded-full bg-current" />}
      {children}
    </span>
  );
}
