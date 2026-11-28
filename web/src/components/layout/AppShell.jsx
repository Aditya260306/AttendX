import { Sidebar } from './Sidebar';

export function AppShell({ children }) {
  return (
    <div className="flex h-screen w-screen overflow-hidden bg-paper">
      <Sidebar />
      <div className="flex-1 flex flex-col min-w-0">{children}</div>
    </div>
  );
}
