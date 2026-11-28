import { lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import { AppShell } from './components/layout/AppShell';
import { PageErrorBoundary } from './components/PageErrorBoundary';
import { useAuth } from './auth/AuthProvider';
const LoginPage = lazy(() => import('./auth/LoginPage'));

// Each page is downloaded only when first opened.
const Dashboard = lazy(() => import('./pages/Dashboard'));
const Attendance = lazy(() => import('./pages/Attendance'));
const Employees = lazy(() => import('./pages/Employees'));
const EmployeeProfile = lazy(() => import('./pages/EmployeeProfile'));
const Devices = lazy(() => import('./pages/Devices'));
const Payroll = lazy(() => import('./pages/Payroll'));
const Settings = lazy(() => import('./pages/Settings'));
const Backstage = lazy(() => import('./pages/Backstage'));
const PrintSlips = lazy(() => import('./pages/PrintSlips'));
const PrintRegister = lazy(() => import('./pages/PrintRegister'));

const PageFallback = () => <div className="flex-1" />;

export default function App() {
  const { session, loading } = useAuth();
  // Local development only: VITE_AUTH_DISABLED=true skips the sign-in screen (ignored in production builds).
  const devNoAuth = import.meta.env.DEV && import.meta.env.VITE_AUTH_DISABLED === 'true';
  if (loading && !devNoAuth) return null;
  if (!session && !devNoAuth) {
    return (
      <Suspense fallback={null}>
        <LoginPage />
      </Suspense>
    );
  }
  // Print pages render without the app frame.
  if (window.location.pathname.startsWith('/print/')) {
    return (
      <BrowserRouter>
        <PageErrorBoundary>
          <Suspense fallback={null}>
            <Routes>
              <Route path="/print/slip/:id" element={<PrintSlips />} />
              <Route path="/print/slips" element={<PrintSlips />} />
              <Route path="/print/register" element={<PrintRegister />} />
            </Routes>
          </Suspense>
        </PageErrorBoundary>
      </BrowserRouter>
    );
  }

  return (
    <BrowserRouter>
      <AppShell>
        <PageErrorBoundary>
        <Suspense fallback={<PageFallback />}>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/attendance" element={<Attendance />} />
          <Route path="/employees" element={<Employees />} />
          <Route path="/employees/:id" element={<EmployeeProfile />} />
          <Route path="/devices" element={<Devices />} />
          <Route path="/payroll" element={<Payroll />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/file" element={<Backstage />} />
          <Route path="/file/:section" element={<Backstage />} />
        </Routes>
        </Suspense>
        </PageErrorBoundary>
      </AppShell>
      <Toaster
        position="bottom-right"
        containerStyle={{ bottom: 40, right: 16 }}
        toastOptions={{ style: { fontSize: 12, borderRadius: 8, border: '1px solid #e6e6e6', boxShadow: '0 8px 24px rgba(0,0,0,0.12)', padding: '8px 12px' } }}
      />
    </BrowserRouter>
  );
}
