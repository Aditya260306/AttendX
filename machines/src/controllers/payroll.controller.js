const { supabase } = require('../config/supabase');
const { monthBounds, localDateStr, addDays, weekendSet, normaliseStatus, fetchAll } = require('../utils/attendance-utils');
const { computeEmployeePayroll, salaryForMonth } = require('../services/payroll-calc');
const { loadLeaves, leaveDaysFor } = require('../services/company-leaves');

// Normalize "YYYY-MM" or "YYYY-MM-DD" to a full "YYYY-MM-01" date string
function normalizeMonth(month) {
  if (!month) return month;
  return month.length === 7 ? `${month}-01` : month;
}

// Get payroll for month
exports.getPayrollMonth = async (req, res) => {
  try {
    const { month } = req.query;

    if (!month) {
      return res.status(400).json({
        success: false,
        error: 'Missing required parameter: month (YYYY-MM-01)'
      });
    }

    const { data, error } = await supabase
      .from('payroll')
      .select('*')
      .eq('payroll_month', normalizeMonth(month))
      .order('created_at', { ascending: false });

    if (error) throw error;

    const cleanedData = data.map(p => ({
      ...p,
      net_pay: Math.max(0, Number(p.net_pay))
    }));

    res.json({
      success: true,
      month,
      count: cleanedData.length,
      data: cleanedData
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
};

// Get employee payroll
exports.getEmployeePayroll = async (req, res) => {
  try {
    const { employee_id } = req.params;
    const { month } = req.query;

    let query = supabase
      .from('payroll')
      .select('*')
      .eq('employee_id', employee_id)
      .order('payroll_month', { ascending: false });

    if (month) {
      query = query.eq('payroll_month', normalizeMonth(month));
    }

    const { data, error } = await query;

    if (error) throw error;

    const cleanedData = data.map(p => ({
      ...p,
      net_pay: Math.max(0, Number(p.net_pay))
    }));

    res.json({
      success: true,
      employee_id,
      data: cleanedData
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
};

// Compute payroll for month.
// POST /api/payroll/compute { month, dry_run? }
// - Locked/finalised slips are never touched.
// - Slips edited by hand are kept unless their employee id is listed in `reset_ids`.
// - `employee_ids` limits the run to those employees (used by "Reset to calculated").
// - dry_run: true returns the computed rows without writing anything.
exports.computePayroll = async (req, res) => {
  try {
    const { month, dry_run, reset_ids = [], employee_ids = null } = req.body;
    const resetSet = new Set(reset_ids.map(String));
    const onlySet = Array.isArray(employee_ids) ? new Set(employee_ids.map(String)) : null;
    if (!month || !/^\d{4}-\d{2}/.test(month)) {
      return res.status(400).json({ success: false, error: 'Missing or invalid parameter: month (YYYY-MM)' });
    }

    const bounds = monthBounds(month);
    const monthDate = bounds.start;
    const today = localDateStr();
    // Look-back/ahead window so the weekly-off absence-streak rule can see across month edges.
    const windowStart = addDays(bounds.start, -14);
    const windowEnd = addDays(bounds.end, 14);

    const [employees, rulesRes, attendance, salaries, holidaysRes, existingRes, devicesRes, leaves] = await Promise.all([
      fetchAll(() => supabase.from('employees').select('*').eq('is_deleted', false).order('id')),
      supabase.from('attendance_rules').select('*').order('created_at', { ascending: true }).limit(1).maybeSingle(),
      fetchAll(() => supabase.from('daily_attendance')
        .select('enroll_number, work_date, status, total_hours, discard_overtime')
        .gte('work_date', windowStart).lte('work_date', windowEnd)
        .order('work_date', { ascending: true }).order('enroll_number', { ascending: true })),
      fetchAll(() => supabase.from('salary_structure').select('*').order('id')),
      supabase.from('holidays').select('holiday_date').gte('holiday_date', windowStart).lte('holiday_date', windowEnd),
      supabase.from('payroll').select('*').eq('payroll_month', monthDate),
      supabase.from('devices').select('*'),
      loadLeaves(windowStart, windowEnd),
    ]);
    if (rulesRes.error) throw rulesRes.error;
    if (holidaysRes.error) throw holidaysRes.error;
    if (existingRes.error) throw existingRes.error;
    if (devicesRes.error) throw devicesRes.error;

    const rules = rulesRes.data || {};
    const ot = {
      otThresholdHours: Number(rules.working_hours_per_day) > 0 ? Number(rules.working_hours_per_day) : 8,
      otMinHours: (Number.isFinite(Number(rules.ot_min_minutes)) ? Number(rules.ot_min_minutes) : 30) / 60,
      otRate: Number(rules.overtime_rate) > 0 ? Number(rules.overtime_rate) : 1,
    };
    const deviceOt = Object.fromEntries((devicesRes.data || []).map((d) => [d.id, d.overtime_enabled !== false]));

    const weekendDays = weekendSet(rulesRes.data?.weekend_days);
    const holidaySet = new Set((holidaysRes.data || []).map((h) => String(h.holiday_date).slice(0, 10)));

    const attendanceByEnroll = {};
    for (const a of attendance) (attendanceByEnroll[a.enroll_number] ||= []).push(a);

    const salariesByEmployee = {};
    for (const s of salaries) (salariesByEmployee[s.employee_id] ||= []).push(s);

    const lockedIds = new Set((existingRes.data || [])
      .filter((p) => p.locked || p.status === 'finalized')
      .map((p) => p.employee_id));
    const editedIds = new Set((existingRes.data || [])
      .filter((p) => p.is_edited && !resetSet.has(String(p.employee_id)))
      .map((p) => p.employee_id));

    const payrollRecords = [];
    const overtimeDaysByEmployee = {};
    const skipped = { locked: 0, edited: 0, noSalary: [], notInMonth: 0 };

    for (const employee of employees) {
      const rows = attendanceByEnroll[employee.enroll_number] || [];
      const workedInMonth = rows.some((a) => a.work_date >= bounds.start && a.work_date <= bounds.end
        && ['present', 'half-day'].includes(normaliseStatus(a.status)));
      // Active employees always get a slip; inactive ones only if they worked during the month.
      if (!employee.is_active && !workedInMonth) { skipped.notInMonth++; continue; }
      if (employee.joining_date && String(employee.joining_date).slice(0, 10) > bounds.end) { skipped.notInMonth++; continue; }
      if (onlySet && !onlySet.has(String(employee.id))) continue;
      if (lockedIds.has(employee.id)) { skipped.locked++; continue; }
      if (editedIds.has(employee.id)) { skipped.edited++; continue; }

      const salary = salaryForMonth(salariesByEmployee[employee.id] || [], bounds);
      if (!salary) { skipped.noSalary.push(employee.name || employee.enroll_number); continue; }

      const { record, overtimeDays } = computeEmployeePayroll({
        employee, salary, attendance: rows, bounds, weekendDays, holidaySet, today, monthDate,
        knownStart: windowStart, knownEnd: windowEnd < today ? windowEnd : today,
        leaveDays: leaveDaysFor(leaves, employee, windowStart, windowEnd),
        ot, deviceOtEnabled: employee.primary_device_id ? deviceOt[employee.primary_device_id] !== false : true,
      });
      // A reset slip starts clean again (columns exist once database/008 has run).
      if (resetSet.has(String(employee.id)) && existingRes.data?.[0] && 'is_edited' in existingRes.data[0]) {
        record.is_edited = false;
        record.extra_lines = [];
      }
      payrollRecords.push(record);
      overtimeDaysByEmployee[employee.id] = overtimeDays;
    }

    if (dry_run) {
      return res.json({ success: true, dry_run: true, month: bounds.yearMonth, count: payrollRecords.length, skipped, data: payrollRecords });
    }

    let data = [];
    if (payrollRecords.length) {
      const result = await supabase.from('payroll')
        .upsert(payrollRecords, { onConflict: 'employee_id,payroll_month' })
        .select();
      if (result.error) throw result.error;
      data = result.data;

      // Replace the per-day overtime breakdown for every slip we just recomputed.
      const ids = data.map((p) => p.id);
      const { error: delErr } = await supabase.from('overtime_details').delete().in('payroll_id', ids);
      if (delErr) throw delErr;
      const overtimeRows = data.flatMap((p) =>
        (overtimeDaysByEmployee[p.employee_id] || []).map((d) => ({ ...d, payroll_id: p.id })));
      if (overtimeRows.length) {
        const { error: otError } = await supabase.from('overtime_details').insert(overtimeRows);
        if (otError) throw otError;
      }
    }

    res.json({
      success: true,
      message: `Payroll computed for ${data.length} employees`
        + (skipped.locked ? ` · ${skipped.locked} finalised slip(s) left unchanged` : '')
        + (skipped.edited ? ` · ${skipped.edited} edited slip(s) kept` : ''),
      month: bounds.yearMonth,
      count: data.length,
      skipped,
      data: data.map((p) => ({ ...p, net_pay: Math.max(0, Number(p.net_pay)) })),
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
};

// Finalize payroll
exports.finalizePayroll = async (req, res) => {
  try {
    const { month } = req.body;

    if (!month) {
      return res.status(400).json({
        success: false,
        error: 'Missing required parameter: month'
      });
    }

    const { data, error } = await supabase
      .from('payroll')
      .update({
        status: 'finalized',
        locked: true,
        approved_by: req.user?.name || 'admin',
        approved_at: new Date().toISOString()
      })
      .eq('payroll_month', normalizeMonth(month))
      .eq('status', 'draft')
      .select();

    if (error) throw error;

    res.json({
      success: true,
      message: `Payroll finalized for ${data.length} employees`,
      month,
      count: data.length,
      data
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
};

// Get salary slip
exports.getSalarySlip = async (req, res) => {
  try {
    const { payroll_id } = req.params;
    const { data: payroll, error: payrollError } = await supabase.from('payroll').select('*').eq('id', payroll_id).maybeSingle();
    if (payrollError) throw payrollError;
    if (!payroll) return res.status(404).json({ success: false, error: 'Salary slip not found' });

    const [empRes, otRes, rulesRes] = await Promise.all([
      supabase.from('employees').select('name, enroll_number, department, designation, base_salary, joining_date').eq('id', payroll.employee_id).maybeSingle(),
      supabase.from('overtime_details').select('*').eq('payroll_id', payroll_id).order('work_date'),
      supabase.from('attendance_rules').select('company_name').order('created_at', { ascending: true }).limit(1).maybeSingle(),
    ]);
    for (const r of [empRes, otRes, rulesRes]) if (r.error) throw r.error;

    res.json({
      success: true,
      data: {
        ...payroll,
        net_pay: Math.max(0, Number(payroll.net_pay)),
        employee: empRes.data || null,
        overtime_details: otRes.data || [],
        company_name: rulesRes.data?.company_name || null,
      },
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
};


// Update a single payroll record (draft only)
// Edit a payslip by hand. PUT /api/payroll/:id
// Body: any of the numbers below, `extra_lines` [{label, amount}], `notes`, and a required `reason`.
// Totals are always recalculated here: total earnings = basic earned + overtime + extra lines,
// net pay = total earnings (no PF / tax). Every changed field is written to payroll_edits.
const EDITABLE_NUMBERS = ['total_days', 'days_attended', 'days_absent', 'days_half', 'one_day_salary',
  'base_salary_earned', 'overtime_hours', 'overtime_amount'];
const round2 = (n) => Math.round(Number(n) * 100) / 100;
const isMissingTable = (error) => error && (error.code === '42P01' || error.code === 'PGRST205');

async function logEdits(payrollId, changes, reason, user) {
  if (!changes.length) return;
  const asText = (v) => (v == null ? null : (typeof v === 'object' ? JSON.stringify(v) : String(v)));
  const rows = changes.map(([field, oldV, newV]) => ({
    payroll_id: payrollId, field, old_value: asText(oldV), new_value: asText(newV),
    reason, edited_by: user?.email || user?.id || null,
  }));
  const { error } = await supabase.from('payroll_edits').insert(rows);
  if (error && !isMissingTable(error)) throw error;
}

exports.updatePayroll = async (req, res) => {
  try {
    const { id } = req.params;
    const { data: existing, error: fetchError } = await supabase.from('payroll').select('*').eq('id', id).maybeSingle();
    if (fetchError) throw fetchError;
    if (!existing) return res.status(404).json({ success: false, error: 'Payroll record not found' });
    if (existing.locked) {
      return res.status(400).json({ success: false, error: 'This slip is finalised and locked. Unlock it before editing.' });
    }
    const reason = String(req.body.reason || '').trim();
    if (!reason) return res.status(400).json({ success: false, error: 'Please give a reason for the change' });

    const patch = {};
    for (const key of EDITABLE_NUMBERS) {
      if (req.body[key] === undefined) continue;
      const n = Number(req.body[key]);
      if (!Number.isFinite(n) || n < 0) return res.status(400).json({ success: false, error: `${key} must be a number ≥ 0` });
      patch[key] = round2(n);
    }
    if (req.body.notes !== undefined) patch.notes = String(req.body.notes).slice(0, 4000);

    if (req.body.extra_lines !== undefined) {
      if (!('extra_lines' in existing)) {
        return res.status(400).json({ success: false, error: 'Extra payslip lines need database update 008 — run it in Supabase first.' });
      }
      const lines = req.body.extra_lines;
      if (!Array.isArray(lines) || lines.length > 20) return res.status(400).json({ success: false, error: 'extra_lines must be a list (max 20)' });
      const cleanLines = [];
      for (const l of lines) {
        const label = String(l?.label || '').trim().slice(0, 60);
        const amount = Number(l?.amount);
        if (!label || !Number.isFinite(amount)) return res.status(400).json({ success: false, error: 'Each extra line needs a label and an amount' });
        cleanLines.push({ label, amount: round2(amount) });
      }
      patch.extra_lines = cleanLines;
    }
    if (!Object.keys(patch).length) return res.status(400).json({ success: false, error: 'Nothing to change' });

    const merged = { ...existing, ...patch };
    const extras = (merged.extra_lines || []).reduce((sum, l) => sum + Number(l.amount || 0), 0);
    const totalEarnings = round2(Number(merged.base_salary_earned || 0) + Number(merged.overtime_amount || 0) + extras);
    if (totalEarnings < 0) return res.status(400).json({ success: false, error: 'Net pay can’t be below zero' });
    patch.total_earnings = totalEarnings;
    patch.total_deductions = 0;
    patch.net_pay = totalEarnings;
    if ('is_edited' in existing) patch.is_edited = true;

    const same = (a, b) => (typeof b === 'number' ? Number(a) === b : JSON.stringify(a ?? null) === JSON.stringify(b ?? null));
    const changes = Object.keys(patch)
      .filter((k) => !['is_edited', 'total_deductions'].includes(k) && !same(existing[k], patch[k]))
      .map((k) => [k, existing[k], patch[k]]);

    const { data, error } = await supabase.from('payroll').update(patch).eq('id', id).select().single();
    if (error) throw error;
    await logEdits(id, changes, reason, req.user);
    res.json({ success: true, data, changed: changes.map((c) => c[0]) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
};

// Change history for one slip. GET /api/payroll/:id/history
exports.getPayrollHistory = async (req, res) => {
  try {
    const { data, error } = await supabase.from('payroll_edits').select('*')
      .eq('payroll_id', req.params.id).order('edited_at', { ascending: false }).limit(200);
    if (error) {
      if (isMissingTable(error)) return res.json({ success: true, data: [] });
      throw error;
    }
    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
};

// Throw away hand edits and recalculate one slip. POST /api/payroll/:id/reset { reason? }
exports.resetPayroll = async (req, res) => {
  try {
    const { data: slip, error } = await supabase.from('payroll').select('*').eq('id', req.params.id).maybeSingle();
    if (error) throw error;
    if (!slip) return res.status(404).json({ success: false, error: 'Payroll record not found' });
    if (slip.locked) return res.status(400).json({ success: false, error: 'This slip is finalised and locked. Unlock it first.' });

    const result = await new Promise((resolve) => {
      const fakeRes = {
        statusCode: 200,
        status(c) { this.statusCode = c; return this; },
        json(body) { resolve({ status: this.statusCode, body }); return this; },
      };
      exports.computePayroll({
        body: { month: String(slip.payroll_month).slice(0, 7), employee_ids: [slip.employee_id], reset_ids: [slip.employee_id] },
        user: req.user,
      }, fakeRes);
    });
    if (result.status >= 400 || !result.body.success) return res.status(result.status || 500).json(result.body);
    await logEdits(slip.id, [['reset', 'edited', 'calculated']], String(req.body?.reason || 'Reset to calculated'), req.user);
    res.json({ success: true, data: result.body.data?.[0] || null });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
};


// Unlock a single finalized payroll record (revert to draft)
exports.unlockPayroll = async (req, res) => {
  try {
    const { id } = req.params;

    const { data: existing, error: fetchError } = await supabase
      .from('payroll')
      .select('id, status, locked')
      .eq('id', id)
      .single();

    if (fetchError || !existing) {
      return res.status(404).json({ success: false, error: 'Payroll record not found' });
    }

    if (!existing.locked) {
      return res.status(400).json({ success: false, error: 'Record is not locked — nothing to unlock' });
    }

    const { data, error } = await supabase
      .from('payroll')
      .update({
        status: 'draft',
        locked: false,
        approved_by: null,
        approved_at: null
      })
      .eq('id', id)
      .select()
      .single();

    if (error) throw error;

    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
};

// Export payroll for bank transfer
exports.exportPayroll = async (req, res) => {
  try {
    const { month } = req.query;

    if (!month) {
      return res.status(400).json({
        success: false,
        error: 'Missing required parameter: month'
      });
    }

    const { data, error } = await supabase
      .from('payroll')
      .select('*')
      .eq('payroll_month', normalizeMonth(month))
      .eq('status', 'finalized');

    if (error) throw error;

    const employeeIds = data.map(p => p.employee_id);
    const { data: employees } = employeeIds.length
      ? await supabase.from('employees').select('id, name, enroll_number').in('id', employeeIds)
      : { data: [] };
    const employeeMap = Object.fromEntries((employees || []).map(e => [e.id, e]));

    // Format for bank transfer
    const bankData = data.map(p => {
      const emp = employeeMap[p.employee_id];
      return {
        enroll_number: emp?.enroll_number,
        employee_name: emp?.name,
        account_number: 'TO_BE_ADDED',
        amount: Math.max(0, Number(p.net_pay)),
        reference: `${month}-${emp?.enroll_number}`
      };
    });

    res.json({
      success: true,
      month,
      count: bankData.length,
      data: bankData
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
};
