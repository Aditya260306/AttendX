import { useShell } from './ShellContext';
import { useDeviceHealth, usePayrollState } from './useShellData';
const shortMonth = (ym) => new Date(`${ym}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });

// Status bar — only the truth: what the page is showing, devices online, this month's payroll.
export function StatusBar() {
  const { chrome } = useShell();
  const status = chrome?.ref.current?.status;
  const { online, total, loaded } = useDeviceHealth();
  const payroll = usePayrollState();
  const allOnline = total > 0 && online === total;
  return (
    <footer data-shell-chrome className="h-[26px] shrink-0 flex items-center justify-between gap-4 px-4 bg-surface border-t border-border text-body text-text-secondary">
      <div className="flex items-center gap-4 min-w-0">
        <span>{chrome?.ref.current?.busy ? 'Working…' : 'Ready'}</span>
        {status && <span className="truncate">{status}</span>}
      </div>
      <div className="flex items-center gap-4 shrink-0">
        {loaded && total > 0 && (
          <span className="flex items-center gap-1.5">
            <span className={`size-1.5 rounded-full ${allOnline ? 'bg-success' : 'bg-danger'}`} />
            Devices {online}/{total} online
          </span>
        )}
        {payroll.label && (
          <span className="hidden sm:inline">{shortMonth(payroll.month)} payroll · {payroll.label}</span>
        )}
      </div>
    </footer>
  );
}
