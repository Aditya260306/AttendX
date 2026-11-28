import { useState } from 'react';
import { motion } from 'framer-motion';
import { supabase } from '../lib/supabaseClient';
import { Field, Input } from '../components/ui/Input';
import { Button } from '../components/ui/Button';
import { Icon } from '../components/ui/Icon';
import { springSoft } from '../lib/motion';

// Sign-in — same title bar look as the app, so the desktop window can still be dragged and closed.
export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const desktop = Boolean(window.desktop?.isDesktop);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (err) setError(err.message === 'Invalid login credentials' ? 'Wrong email or password.' : err.message);
    setBusy(false);
  };

  return (
    <div className="h-screen w-screen flex flex-col bg-app">
      <header className="app-drag h-[52px] shrink-0 flex items-center gap-3 pl-4 bg-surface border-b border-border" style={{ paddingRight: desktop ? 150 : 16 }}>
        <img src="/bsipl-logo.png" alt="Building Solutions" className="h-[30px] w-auto select-none" draggable={false} />
        <span className="w-px h-6 bg-border" />
        <span className="text-title font-medium text-text-secondary">Attendance</span>
      </header>

      <div className="flex-1 flex items-center justify-center p-6">
        <motion.form
          onSubmit={submit}
          initial={{ opacity: 0, y: 12, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={springSoft}
          className="w-full max-w-[380px] bg-surface rounded-card border border-border shadow-[0_8px_32px_rgba(0,0,0,0.06)] p-7 flex flex-col gap-4"
        >
          <img src="/bsipl-logo.png" alt="Building Solutions" className="h-14 w-auto self-start" />
          <div>
            <h1 className="text-display font-semibold">Sign in</h1>
            <p className="text-body text-text-secondary mt-0.5">Attendance & payroll · Building Solutions India Pvt. Ltd.</p>
          </div>
          <Field label="Email">
            <Input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} autoFocus placeholder="you@bsipl.in" />
          </Field>
          <Field label="Password">
            <div className="relative">
              <Input type={show ? 'text' : 'password'} autoComplete="current-password" required value={password}
                onChange={(e) => setPassword(e.target.value)} className="w-full pr-9" />
              <button type="button" onClick={() => setShow((v) => !v)} title={show ? 'Hide password' : 'Show password'}
                className="absolute right-1 top-1/2 -translate-y-1/2 p-1 rounded-control text-text-secondary hover:bg-hover">
                <Icon name="eye" size={16} />
              </button>
            </div>
          </Field>
          {error && (
            <motion.div initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: [0, -4, 4, -2, 0] }} transition={{ duration: 0.35 }}
              className="flex items-center gap-2 text-body text-danger bg-danger-bg rounded-control px-3 py-2">
              <Icon name="alert" size={16} />{error}
            </motion.div>
          )}
          <Button variant="primary" icon="lock" type="submit" disabled={busy} className="h-9">
            {busy ? 'Signing in…' : 'Sign in'}
          </Button>
          <p className="text-caption text-text-tertiary">Forgot your password? Ask your administrator to reset it.</p>
        </motion.form>
      </div>
    </div>
  );
}
