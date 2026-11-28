-- ============================================================================
-- 006_prune_redundant_columns.sql
-- AttendX Attendance Management System - Database Optimization & Cleanup Migration
-- ============================================================================

-- 1. Drop redundant/unused columns from employees
ALTER TABLE public.employees
  DROP COLUMN IF EXISTS allowances,
  DROP COLUMN IF EXISTS deductions,
  DROP COLUMN IF EXISTS total_salary,
  DROP COLUMN IF EXISTS assigned_devices,
  DROP COLUMN IF EXISTS created_by,
  DROP COLUMN IF EXISTS updated_by;

-- 2. Drop redundant/unused columns from daily_attendance
ALTER TABLE public.daily_attendance
  DROP COLUMN IF EXISTS grace_applied,
  DROP COLUMN IF EXISTS is_excluded;

-- 3. Drop redundant/unused columns from payroll
ALTER TABLE public.payroll
  DROP COLUMN IF EXISTS max_consecutive_absence,
  DROP COLUMN IF EXISTS absence_window_start,
  DROP COLUMN IF EXISTS absence_window_end;

-- 4. Drop redundant/unused columns from salary_structure
ALTER TABLE public.salary_structure
  DROP COLUMN IF EXISTS other_allowances,
  DROP COLUMN IF EXISTS other_deductions,
  DROP COLUMN IF EXISTS created_by;

-- 5. Drop redundant/unused columns from devices
ALTER TABLE public.devices
  DROP COLUMN IF EXISTS grace_period_override;

-- 6. Add composite performance indexes for ultra-fast queries
CREATE INDEX IF NOT EXISTS idx_raw_punches_time_enroll
  ON public.raw_punches (punch_time DESC, enroll_number);

CREATE INDEX IF NOT EXISTS idx_daily_attendance_date_enroll
  ON public.daily_attendance (work_date DESC, enroll_number);

CREATE INDEX IF NOT EXISTS idx_payroll_month_emp
  ON public.payroll (payroll_month DESC, employee_id);
