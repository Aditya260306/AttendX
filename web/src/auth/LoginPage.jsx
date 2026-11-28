import { useState } from 'react';
import { LogIn } from 'lucide-react';
import { supabase } from '../lib/supabaseClient';
import { Field, Input } from '../components/ui/Input';
import { Button } from '../components/ui/Button';

export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (err) setError(err.message === 'Invalid login credentials' ? 'Wrong email or password.' : err.message);
    setBusy(false);
  };

  return (
    <div className="h-screen w-screen flex items-center justify-center bg-paper p-6">
      <form onSubmit={submit} className="w-full max-w-[380px] glass rounded-card border border-[var(--color-hairline)] p-8 flex flex-col gap-5">
        <div>
          <div className="font-serif text-[24px] text-ink">AttendX</div>
          <div className="text-[13px] text-ink-muted mt-1">Building Solutions India Pvt. Ltd. — sign in to continue</div>
        </div>
        <Field label="Email">
          <Input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
        </Field>
        <Field label="Password">
          <Input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        {error && <div className="text-[13px] text-mauve bg-mauve-soft rounded-control px-3 py-2">{error}</div>}
        <Button variant="primary" icon={LogIn} type="submit" disabled={busy} className="h-10">
          {busy ? 'Signing in…' : 'Sign in'}
        </Button>
        <div className="text-[12px] text-ink-muted">Forgot your password? Ask your administrator to reset it.</div>
      </form>
    </div>
  );
}
