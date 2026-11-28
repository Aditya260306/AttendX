-- ============================================================================
-- 008_leave_ot_payslip.sql — Phase 4 features
--   A. Company leave (festivals / declared days off), scoped to everyone or
--      selected departments / devices / employees. Paid by default.
--   C. Overtime eligibility per device + overtime settings.
--   D. Fully editable payslips: extra lines, edited flag, change history.
--   Also: remove the payroll trigger that overwrote the API's figures.
-- Safe to run more than once. Run in Supabase → SQL Editor.
-- ============================================================================

-- A. Company leave ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.company_leaves (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name         TEXT NOT NULL,                       -- e.g. "Diwali", "Factory shutdown"
  start_date   DATE NOT NULL,
  end_date     DATE NOT NULL,
  paid         BOOLEAN NOT NULL DEFAULT TRUE,
  scope        TEXT NOT NULL DEFAULT 'all'
               CHECK (scope IN ('all', 'departments', 'devices', 'employees')),
  scope_values TEXT[] NOT NULL DEFAULT '{}',        -- department names / device ids / employee ids
  note         TEXT,
  created_by   TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (end_date >= start_date)
);
CREATE INDEX IF NOT EXISTS idx_company_leaves_dates ON public.company_leaves (start_date, end_date);
ALTER TABLE public.company_leaves ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.company_leaves FROM anon, authenticated;

-- C. Overtime -----------------------------------------------------------------
ALTER TABLE public.devices          ADD COLUMN IF NOT EXISTS overtime_enabled BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE public.attendance_rules ADD COLUMN IF NOT EXISTS ot_min_minutes  INTEGER NOT NULL DEFAULT 30;
-- (existing) attendance_rules.working_hours_per_day = OT starts after this many hours (default 8)
-- (existing) attendance_rules.overtime_rate         = OT pay multiplier (default 1)
-- (existing) employees.overtime_eligible            = per-employee switch

-- D. Editable payslips --------------------------------------------------------
ALTER TABLE public.payroll ADD COLUMN IF NOT EXISTS is_edited   BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.payroll ADD COLUMN IF NOT EXISTS extra_lines JSONB   NOT NULL DEFAULT '[]'::jsonb;
-- extra_lines: [{ "label": "Diwali bonus", "amount": 2000 }, { "label": "Adjustment", "amount": -500 }]

CREATE TABLE IF NOT EXISTS public.payroll_edits (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payroll_id  UUID NOT NULL REFERENCES public.payroll(id) ON DELETE CASCADE,
  field       TEXT NOT NULL,
  old_value   TEXT,
  new_value   TEXT,
  reason      TEXT,
  edited_by   TEXT,
  edited_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_payroll_edits_payroll ON public.payroll_edits (payroll_id, edited_at DESC);
ALTER TABLE public.payroll_edits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.payroll_edits FROM anon, authenticated;

-- The API is the only place pay is calculated. This trigger recomputed one_day_salary
-- (always ÷30) and net_pay on every save, silently undoing edits.
DROP TRIGGER IF EXISTS trigger_payroll_calculate_amounts ON public.payroll;

-- Housekeeping from the audit: exactly one attendance_rules row.
CREATE UNIQUE INDEX IF NOT EXISTS uq_attendance_rules_single ON public.attendance_rules ((true));

-- Check
SELECT
  (SELECT count(*) FROM information_schema.tables  WHERE table_name = 'company_leaves')                         AS company_leaves_table,
  (SELECT count(*) FROM information_schema.columns WHERE table_name = 'devices' AND column_name = 'overtime_enabled') AS device_ot_column,
  (SELECT count(*) FROM information_schema.columns WHERE table_name = 'payroll' AND column_name = 'extra_lines')      AS payslip_lines_column,
  (SELECT count(*) FROM pg_trigger WHERE tgname = 'trigger_payroll_calculate_amounts')                              AS old_trigger_left;
