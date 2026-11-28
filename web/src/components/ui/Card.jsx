export function Card({ children, className = '', onClick, onContextMenu, hoverable = false }) {
  return (
    <div
      onClick={onClick}
      onContextMenu={onContextMenu}
      className={`relative glass rounded-card border border-[var(--color-hairline)] overflow-hidden ${
        hoverable ? 'cursor-pointer hover:border-[var(--color-hairline-strong)] transition-colors' : ''
      } ${className}`}
    >
      {children}
    </div>
  );
}

export function CardHeader({ title, subtitle, action }) {
  return (
    <div className="flex items-start justify-between px-6 pt-6">
      <div>
        <h3 className="text-[14.5px] font-medium text-ink tracking-[-0.01em]">{title}</h3>
        {subtitle && <p className="text-[13px] text-ink-muted mt-1">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}
