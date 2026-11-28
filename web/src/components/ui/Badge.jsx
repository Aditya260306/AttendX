const STATUS_STYLES = {
  good: 'bg-sage-soft text-sage',
  attention: 'bg-mauve-soft text-mauve',
  critical: 'bg-[var(--color-hairline)] text-ink',
  neutral: 'bg-[var(--color-hairline)] text-ink-muted',
};

const DOT_STYLES = {
  good: 'bg-sage',
  attention: 'bg-mauve',
  critical: 'bg-ink',
  neutral: 'bg-ink-muted',
};

export function Badge({ status = 'neutral', children, dot = true }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-pill text-[11.5px] font-medium tracking-wide ${STATUS_STYLES[status]}`}
    >
      {dot && <span className={`w-1.5 h-1.5 rounded-full ${DOT_STYLES[status]}`} />}
      {children}
    </span>
  );
}
