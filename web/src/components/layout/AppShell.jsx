import { useLocation } from 'react-router-dom';
import { motion } from 'framer-motion';
import { springSoft } from '../../lib/motion';
import { ShellProvider } from './ShellContext';
import { TitleBar } from './TitleBar';
import { Ribbon } from './Ribbon';
import { NavPane } from './NavPane';
import { StatusBar } from './StatusBar';
import { CommandPalette } from './CommandPalette';

function PageTransition({ children }) {
  const { pathname } = useLocation();
  const section = pathname.split('/')[1] || 'home';
  return (
    <motion.div key={section} className="flex-1 min-h-0 flex flex-col"
      initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={springSoft}>
      {children}
    </motion.div>
  );
}

// Office-style frame with a Figma look:
// title bar · ribbon · [navigation | page] · status bar
export function AppShell({ children }) {
  const { pathname } = useLocation();
  const backstage = pathname.startsWith('/file');
  return (
    <ShellProvider>
      <div className="h-screen w-screen flex flex-col overflow-hidden bg-app">
        <TitleBar />
        {!backstage && <Ribbon />}
        <div className="flex-1 flex min-h-0">
          {!backstage && <NavPane />}
          <main className="flex-1 min-w-0 flex flex-col bg-surface">
            <PageTransition>{children}</PageTransition>
          </main>
        </div>
        <StatusBar />
        <CommandPalette />
      </div>
    </ShellProvider>
  );
}
