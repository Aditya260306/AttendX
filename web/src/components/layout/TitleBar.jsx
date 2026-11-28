import { useLocation, useNavigate } from 'react-router-dom';
import { Button } from '../ui/Button';
import { Icon } from '../ui/Icon';
import { isDesktopApp, useShell } from './ShellContext';
import { useDeviceHealth } from './useShellData';

const time = (iso) => new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false });

function SyncPill() {
  const navigate = useNavigate();
  const { devices, online, total, lastSeen, loaded } = useDeviceHealth();
  if (!loaded) return null;
  const offline = total - online;
  const ok = total > 0 && offline === 0;
  const label = !total ? 'No devices'
    : ok ? `Synced ${lastSeen ? time(lastSeen) : ''}`.trim()
      : offline === 1 ? `${devices.find((d) => d.is_active !== false && !['Active', 'Recently Active'].includes(d.health_status))?.name || 'Device'} offline`
        : `${offline} devices offline`;
  return (
    <button
      type="button"
      onClick={() => navigate('/devices')}
      title={ok ? 'All devices are online — open Devices' : 'A device has not synced recently — open Devices'}
      className={`app-no-drag shrink-0 flex items-center gap-1.5 h-6 pl-2 pr-2.5 rounded-full text-body font-semibold whitespace-nowrap
        ${ok ? 'bg-success-bg text-success' : 'bg-danger-bg text-danger'}`}
    >
      <span className={`size-1.5 rounded-full ${ok ? 'bg-success' : 'bg-danger text-danger animate-ping-soft'}`} />
      {label}
    </button>
  );
}

export function TitleBar() {
  const { setPaletteOpen } = useShell();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const hasHistory = window.history.state?.idx > 0;
  const fallback = pathname.startsWith('/employees/') ? '/employees' : '/';

  const goBack = () => {
    if (hasHistory) navigate(-1);
    else navigate(fallback, { replace: true });
  };

  return (
    <header
      data-shell-chrome
      className="app-drag h-[52px] shrink-0 flex items-center gap-3 pl-4 bg-surface border-b border-border"
      // In the desktop app Windows draws minimise / maximise / close in the top-right corner.
      style={{ paddingRight: isDesktopApp ? 150 : 16 }}
    >
      <div className="flex items-center gap-3 min-w-0 shrink-0">
        <Button variant="ghost" size="sm" icon="back" className="app-no-drag"
          aria-label="Back" title="Back" onClick={goBack} disabled={!hasHistory && pathname === '/'}>
          <span className="hidden sm:inline">Back</span>
        </Button>
        <img src="/bsipl-logo.png" alt="Building Solutions" className="h-[30px] w-auto select-none" draggable={false} />
        <span className="hidden sm:block w-px h-6 bg-border" />
        <span className="hidden sm:block text-title font-medium text-text-secondary">Attendance</span>
      </div>

      <div className="flex-1 flex justify-center min-w-0">
        <button
          type="button"
          onClick={() => setPaletteOpen(true)}
          className="app-no-drag flex items-center gap-2 h-7 w-full max-w-[380px] min-w-0 pl-2.5 pr-1.5 rounded-control bg-input text-text-tertiary hover:bg-pressed transition-colors"
        >
          <Icon name="search" size={16} className="text-text-secondary" />
          <span className="flex-1 text-left truncate">Search employees, devices…</span>
          <kbd className="hidden md:block text-caption text-text-secondary border border-border-strong rounded px-1 bg-surface font-sans">Ctrl K</kbd>
        </button>
      </div>

      <SyncPill />
    </header>
  );
}
