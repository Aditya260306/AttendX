-- ============================================================================
-- 007_security_rls.sql — lock every table against the public (anon) key
-- ----------------------------------------------------------------------------
-- Who can still read/write after this:
--   * The AttendX API (machines/) and the office agent (agent/) — they use the
--     service-role key, which bypasses row-level security.
-- Who can NOT anymore:
--   * Anyone holding the anon key (it is public in every browser) or a signed-in
--     user talking to Supabase directly. The web app only uses Supabase to sign in;
--     all data goes through the API, which checks the session.
--
-- Safe to run more than once. Run it in Supabase → SQL Editor.
-- ============================================================================

DO $$
DECLARE
  t record;
  p record;
BEGIN
  -- 1. Turn on RLS for every table in the public schema.
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.tablename);
  END LOOP;

  -- 2. Remove every existing policy (old anon "read all" / "FOR ALL" policies included).
  --    With RLS on and no policies, anon/authenticated get nothing.
  FOR p IN SELECT tablename, policyname FROM pg_policies WHERE schemaname = 'public' LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', p.policyname, p.tablename);
  END LOOP;

  -- 3. Views run with the caller's rights, so they can't be used to read past RLS.
  FOR t IN SELECT viewname AS tablename FROM pg_views WHERE schemaname = 'public' LOOP
    EXECUTE format('ALTER VIEW public.%I SET (security_invoker = on)', t.tablename);
  END LOOP;
END $$;

-- 4. Belt and braces: the public roles get no direct table/function privileges.
REVOKE ALL ON ALL TABLES    IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES    FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM anon, authenticated;

-- Check: every row should show rls_enabled = true and policies = 0.
SELECT c.relname AS table_name, c.relrowsecurity AS rls_enabled,
       (SELECT count(*) FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = c.relname) AS policies
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind = 'r'
ORDER BY 1;
