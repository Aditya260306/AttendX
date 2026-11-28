import { RefreshCw } from 'lucide-react';
import { IconButton } from '../ui/Button';

export function Topbar({ title, subtitle, onRefresh, refreshing }) {
  return (
    <header className="h-16 shrink-0 flex items-center justify-between px-7 border-b border-[var(--color-hairline)]">
      <div>
        <h1 className="font-serif text-[20px] text-ink leading-tight tracking-[-0.01em]">{title}</h1>
        {subtitle && <p className="text-[12.5px] text-ink-muted mt-0.5">{subtitle}</p>}
      </div>

      {onRefresh && (
        <IconButton
          icon={RefreshCw}
          onClick={onRefresh}
          disabled={refreshing}
          className={refreshing ? '[&>svg]:animate-spin' : ''}
        />
      )}
    </header>
  );
}
