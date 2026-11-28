// Supabase is used in the browser only for signing in. All data goes through the AttendX API,
// which checks the session token on every request.
import { createClient } from '@supabase/supabase-js';

export const supabase = createClient(
  window.desktop?.config?.supabaseUrl || import.meta.env.VITE_SUPABASE_URL,
  window.desktop?.config?.supabaseKey || import.meta.env.VITE_SUPABASE_ANON_KEY,
  { auth: { persistSession: true, autoRefreshToken: true } },
);
