-- ============================================================================
-- AttendX Attendance Management System - Complete Database Schema
-- Supabase PostgreSQL - CLEAN VERSION (No GENERATED columns with complex logic)
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pg_trgm";

-- ============================================================================
-- 1. CONFIGURATION TABLES
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.attendance_rules (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  company_name VARCHAR(255) DEFAULT 'Your Company',
  timezone VARCHAR(50) DEFAULT 'Asia/Kolkata',
  currency VARCHAR(10) DEFAULT 'INR',
  shift_start TIME DEFAULT '09:00:00',
  shift_end TIME DEFAULT '18:00:00',
  late_arrival_time TIME DEFAULT '13:30:00',
  grace_period_minutes INT DEFAULT 15,
  weekend_days TEXT[] DEFAULT ARRAY['Sunday'],
  salary_calculation_method VARCHAR(50) DEFAULT '30days',
  working_hours_per_day INT DEFAULT 8,
  overtime_rate DECIMAL(3,2) DEFAULT 1.0,
  enable_gatekeeper BOOLEAN DEFAULT FALSE,
  enable_leave_management BOOLEAN DEFAULT FALSE,
  enable_pf_calculation BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.holidays (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  holiday_date DATE NOT NULL UNIQUE,
  holiday_name VARCHAR(255) NOT NULL,
  description TEXT,
  is_optional BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================================
-- 2. DEVICE MANAGEMENT TABLES
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.devices (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  machine_id INT UNIQUE NOT NULL,
  name VARCHAR(255) NOT NULL,
  ip_address INET NOT NULL,
  port INT DEFAULT 4370,
  serial_number VARCHAR(255),
  firmware VARCHAR(50),
  mac_address VARCHAR(17),
  model VARCHAR(100),
  status VARCHAR(50) DEFAULT 'disconnected',
  last_seen TIMESTAMPTZ,
  last_sync TIMESTAMPTZ,
  grace_period_override INT,
  device_group VARCHAR(100),
  is_active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================================
-- 3. EMPLOYEE MANAGEMENT TABLES
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.employees (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  enroll_number INT UNIQUE NOT NULL,
  name VARCHAR(255) NOT NULL,
  email VARCHAR(255),
  phone VARCHAR(20),
  department VARCHAR(100),
  designation VARCHAR(100),
  employment_type VARCHAR(50) DEFAULT 'full-time',
  joining_date DATE,
  base_salary DECIMAL(12,2) NOT NULL DEFAULT 0,
  allowances JSONB DEFAULT '{}',
  deductions JSONB DEFAULT '{}',
  total_salary DECIMAL(12,2) DEFAULT 0,
  track_attendance BOOLEAN DEFAULT TRUE,
  primary_device_id UUID REFERENCES devices(id),
  assigned_devices UUID[] DEFAULT '{}',
  is_active BOOLEAN DEFAULT TRUE,
  is_deleted BOOLEAN DEFAULT FALSE,
  password VARCHAR(255),
  privilege INT DEFAULT 0,
  card_number VARCHAR(50),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  created_by VARCHAR(255),
  updated_by VARCHAR(255)
);

CREATE TABLE IF NOT EXISTS public.device_users (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  device_id UUID NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  enroll_number INT NOT NULL,
  device_uid INT,
  name VARCHAR(255),
  privilege INT DEFAULT 0,
  card_number VARCHAR(50),
  synced_at TIMESTAMPTZ DEFAULT NOW(),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(device_id, enroll_number)
);

-- ============================================================================
-- 4. ATTENDANCE TRACKING TABLES
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.raw_punches (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  enroll_number INT NOT NULL,
  punch_time TIMESTAMP NOT NULL,
  device_id UUID NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  verify_mode INT DEFAULT 0,
  source VARCHAR(50) DEFAULT 'device',
  added_by VARCHAR(255),
  reason TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(enroll_number, punch_time, device_id)
);

CREATE TABLE IF NOT EXISTS public.daily_attendance (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  work_date DATE NOT NULL,
  enroll_number INT NOT NULL,
  in_time TIMESTAMP,
  out_time TIMESTAMP,
  total_hours DECIMAL(5,2) DEFAULT 0,
  status VARCHAR(50) DEFAULT 'absent',
  is_late BOOLEAN DEFAULT FALSE,
  late_by_mins INT DEFAULT 0,
  grace_applied BOOLEAN DEFAULT FALSE,
  is_excluded BOOLEAN DEFAULT FALSE,
  is_modified BOOLEAN DEFAULT FALSE,
  modification_history JSONB DEFAULT '[]'::jsonb,
  computed_at TIMESTAMPTZ DEFAULT NOW(),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(work_date, enroll_number)
);

-- ============================================================================
-- 5. PAYROLL TABLES
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.salary_structure (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  effective_from DATE DEFAULT CURRENT_DATE,
  effective_to DATE,
  base_salary DECIMAL(12,2) NOT NULL,
  dearness_allowance DECIMAL(12,2) DEFAULT 0,
  house_rent_allowance DECIMAL(12,2) DEFAULT 0,
  transport_allowance DECIMAL(12,2) DEFAULT 0,
  special_allowance DECIMAL(12,2) DEFAULT 0,
  other_allowances JSONB DEFAULT '{}',
  total_salary DECIMAL(12,2) DEFAULT 0,
  professional_tax DECIMAL(12,2) DEFAULT 0,
  provident_fund_employee DECIMAL(12,2) DEFAULT 0,
  provident_fund_employer DECIMAL(12,2) DEFAULT 0,
  other_deductions JSONB DEFAULT '{}',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  created_by VARCHAR(255)
);

CREATE TABLE IF NOT EXISTS public.payroll (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  payroll_month DATE NOT NULL,
  total_days INT DEFAULT 30,
  working_days INT DEFAULT 26,
  days_attended INT DEFAULT 0,
  days_absent INT DEFAULT 0,
  days_half INT DEFAULT 0,
  max_consecutive_absence INT DEFAULT 0,
  absence_window_start DATE,
  absence_window_end DATE,
  sundays_deducted INT DEFAULT 0,
  one_day_salary DECIMAL(12,2) DEFAULT 0,
  base_salary_earned DECIMAL(12,2) DEFAULT 0,
  overtime_hours DECIMAL(8,2) DEFAULT 0,
  overtime_amount DECIMAL(12,2) DEFAULT 0,
  total_earnings DECIMAL(12,2) DEFAULT 0,
  professional_tax DECIMAL(12,2) DEFAULT 0,
  provident_fund DECIMAL(12,2) DEFAULT 0,
  other_deductions DECIMAL(12,2) DEFAULT 0,
  total_deductions DECIMAL(12,2) DEFAULT 0,
  net_pay DECIMAL(12,2) DEFAULT 0,
  status VARCHAR(50) DEFAULT 'draft',
  locked BOOLEAN DEFAULT FALSE,
  prepared_by VARCHAR(255),
  approved_by VARCHAR(255),
  approved_at TIMESTAMPTZ,
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(employee_id, payroll_month)
);

CREATE TABLE IF NOT EXISTS public.overtime_details (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  payroll_id UUID NOT NULL REFERENCES payroll(id) ON DELETE CASCADE,
  work_date DATE NOT NULL,
  enroll_number INT NOT NULL,
  hours_worked DECIMAL(5,2),
  overtime_hours DECIMAL(5,2) DEFAULT 0,
  hourly_rate DECIMAL(10,2),
  overtime_amount DECIMAL(12,2),
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================================
-- 6. COMMAND & QUEUE TABLES
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.device_commands (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  device_id UUID NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  command_type VARCHAR(100) NOT NULL,
  payload JSONB,
  priority INT DEFAULT 5,
  status VARCHAR(50) DEFAULT 'pending',
  result TEXT,
  executed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  created_by VARCHAR(255),
  retries INT DEFAULT 0,
  max_retries INT DEFAULT 3
);

-- ============================================================================
-- 7. AUDIT & LOGGING TABLES
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.sync_history (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  device_id UUID REFERENCES devices(id) ON DELETE SET NULL,
  device_name VARCHAR(255),
  action VARCHAR(100),
  records_count INT DEFAULT 0,
  status VARCHAR(50),
  message TEXT,
  duration_ms INT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.agent_heartbeat (
  agent_id VARCHAR(255) PRIMARY KEY,
  last_ping TIMESTAMPTZ DEFAULT NOW(),
  ip_address INET,
  version VARCHAR(20),
  status VARCHAR(50) DEFAULT 'online',
  machine_statuses JSONB DEFAULT '{}',
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.audit_log (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  table_name VARCHAR(100),
  record_id VARCHAR(255),
  action VARCHAR(50),
  old_values JSONB,
  new_values JSONB,
  changed_by VARCHAR(255),
  change_reason TEXT,
  ip_address INET,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================================
-- 8. INDEXES FOR PERFORMANCE
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_employees_enroll ON employees(enroll_number);
CREATE INDEX IF NOT EXISTS idx_employees_department ON employees(department);
CREATE INDEX IF NOT EXISTS idx_employees_active ON employees(is_active, is_deleted);

CREATE INDEX IF NOT EXISTS idx_raw_punches_date ON raw_punches(punch_time DESC);
CREATE INDEX IF NOT EXISTS idx_raw_punches_enroll ON raw_punches(enroll_number);
CREATE INDEX IF NOT EXISTS idx_raw_punches_device ON raw_punches(device_id);

CREATE INDEX IF NOT EXISTS idx_daily_attendance_date ON daily_attendance(work_date DESC);
CREATE INDEX IF NOT EXISTS idx_daily_attendance_enroll ON daily_attendance(enroll_number);
CREATE INDEX IF NOT EXISTS idx_daily_attendance_late ON daily_attendance(is_late);

CREATE INDEX IF NOT EXISTS idx_payroll_month ON payroll(payroll_month DESC);
CREATE INDEX IF NOT EXISTS idx_payroll_employee ON payroll(employee_id);
CREATE INDEX IF NOT EXISTS idx_payroll_status ON payroll(status);
CREATE INDEX IF NOT EXISTS idx_payroll_locked ON payroll(locked, status);

CREATE INDEX IF NOT EXISTS idx_holidays_date ON holidays(holiday_date);

CREATE INDEX IF NOT EXISTS idx_device_commands_status ON device_commands(device_id, status);
CREATE INDEX IF NOT EXISTS idx_device_commands_created ON device_commands(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_sync_history_device ON sync_history(device_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sync_history_action ON sync_history(action, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_log_record ON audit_log(table_name, record_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_log_user ON audit_log(changed_by, created_at DESC);

-- ============================================================================
-- 9. VIEWS FOR ANALYTICS & REPORTING
-- ============================================================================

CREATE OR REPLACE VIEW public.vw_current_payroll_summary AS
SELECT
  e.enroll_number,
  e.name,
  e.department,
  p.payroll_month,
  p.days_attended,
  p.days_absent,
  p.days_half,
  p.overtime_hours,
  p.base_salary_earned,
  p.overtime_amount,
  p.total_earnings,
  p.total_deductions,
  p.net_pay,
  p.status,
  p.locked
FROM payroll p
JOIN employees e ON p.employee_id = e.id
WHERE p.payroll_month = DATE_TRUNC('month', CURRENT_DATE)::DATE
ORDER BY e.name;

CREATE OR REPLACE VIEW public.vw_attendance_trends AS
SELECT
  e.enroll_number,
  e.name,
  e.department,
  DATE_TRUNC('month', da.work_date)::DATE AS month,
  COUNT(CASE WHEN da.status = 'present' THEN 1 END) AS present_days,
  COUNT(CASE WHEN da.status = 'half-day' THEN 1 END) AS half_days,
  COUNT(CASE WHEN da.status = 'absent' THEN 1 END) AS absent_days,
  COUNT(CASE WHEN da.is_late THEN 1 END) AS late_days,
  ROUND(AVG(da.total_hours)::NUMERIC, 2) AS avg_hours
FROM daily_attendance da
JOIN employees e ON da.enroll_number = e.enroll_number
WHERE da.work_date >= CURRENT_DATE - INTERVAL '90 days'
GROUP BY e.id, e.enroll_number, e.name, e.department, DATE_TRUNC('month', da.work_date)
ORDER BY month DESC, e.name;

CREATE OR REPLACE VIEW public.vw_device_health AS
SELECT
  id,
  name,
  ip_address,
  status,
  last_seen,
  CASE
    WHEN last_seen IS NULL THEN 'Never Connected'
    WHEN NOW() - last_seen < INTERVAL '5 minutes' THEN 'Active'
    WHEN NOW() - last_seen < INTERVAL '1 hour' THEN 'Recently Active'
    WHEN NOW() - last_seen < INTERVAL '24 hours' THEN 'Inactive (<24h)'
    ELSE 'Offline (>24h)'
  END AS health_status,
  EXTRACT(EPOCH FROM (NOW() - last_seen))::INT / 60 AS offline_minutes
FROM devices
ORDER BY last_seen DESC NULLS LAST;

-- ============================================================================
-- 10. FUNCTIONS & TRIGGERS
-- ============================================================================

CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION calculate_salary_structure_total()
RETURNS TRIGGER AS $$
BEGIN
  NEW.total_salary := NEW.base_salary +
    COALESCE(NEW.dearness_allowance, 0) +
    COALESCE(NEW.house_rent_allowance, 0) +
    COALESCE(NEW.transport_allowance, 0) +
    COALESCE(NEW.special_allowance, 0);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION calculate_payroll_amounts()
RETURNS TRIGGER AS $$
DECLARE
  v_total_salary DECIMAL(12,2);
BEGIN
  SELECT total_salary INTO v_total_salary
  FROM salary_structure
  WHERE employee_id = NEW.employee_id
  AND effective_from <= NEW.payroll_month
  AND (effective_to IS NULL OR effective_to >= NEW.payroll_month)
  ORDER BY effective_from DESC
  LIMIT 1;

  NEW.one_day_salary := COALESCE(v_total_salary, 0) / 30;
  NEW.total_deductions := COALESCE(NEW.professional_tax, 0) +
    COALESCE(NEW.provident_fund, 0) +
    COALESCE(NEW.other_deductions, 0);
  NEW.net_pay := COALESCE(NEW.total_earnings, 0) - COALESCE(NEW.total_deductions, 0);

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Triggers
CREATE TRIGGER trigger_attendance_rules_updated
  BEFORE UPDATE ON attendance_rules
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER trigger_devices_updated
  BEFORE UPDATE ON devices
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER trigger_employees_updated
  BEFORE UPDATE ON employees
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER trigger_daily_attendance_updated
  BEFORE UPDATE ON daily_attendance
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER trigger_payroll_updated
  BEFORE UPDATE ON payroll
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER trigger_device_commands_updated
  BEFORE UPDATE ON device_commands
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER trigger_salary_structure_calculate
  BEFORE INSERT OR UPDATE ON salary_structure
  FOR EACH ROW EXECUTE FUNCTION calculate_salary_structure_total();

CREATE TRIGGER trigger_payroll_calculate_amounts
  BEFORE INSERT OR UPDATE ON payroll
  FOR EACH ROW EXECUTE FUNCTION calculate_payroll_amounts();

-- ============================================================================
-- 11. INITIAL DATA
-- ============================================================================

INSERT INTO public.attendance_rules
  (company_name, timezone, currency, shift_start, shift_end, late_arrival_time, grace_period_minutes, weekend_days)
VALUES
  ('Your Company', 'Asia/Kolkata', 'INR', '09:00:00', '18:00:00', '13:30:00', 15, ARRAY['Sunday'])
ON CONFLICT DO NOTHING;

-- ============================================================================
-- END OF SCHEMA
-- ============================================================================
