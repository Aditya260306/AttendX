-- 004_rls_policies.sql
-- Enforce Row Level Security (RLS) across all sensitive tables.
-- By enabling RLS and not providing an explicit permissive policy for the "anon" role,
-- all unauthorized external access is automatically blocked.
-- Our backend service relies on the service_role key, which inherently bypasses RLS,
-- ensuring the application functions normally while securing the database from direct external queries.

ALTER TABLE public.employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payroll ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.overtime_details ENABLE ROW LEVEL SECURITY;

-- If we ever need the frontend to securely fetch directly, we would add policies here.
-- For example:
-- CREATE POLICY "Allow authenticated users to read" ON public.employees FOR SELECT TO authenticated USING (true);
