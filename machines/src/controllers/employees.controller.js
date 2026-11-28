const { supabase } = require('../config/supabase');
const { pick, localDateStr, addDays, fetchAll } = require('../utils/attendance-utils');

/**
 * Record an employee's salary. A change applies from the 1st of the current month: the old
 * structure is closed at the end of last month so earlier months keep the old salary.
 * A structure that already starts this month (or later) is simply updated.
 */
async function setSalary(employeeId, baseSalary, { startFrom = null } = {}) {
  const base = Number(baseSalary);
  const monthStart = `${localDateStr().slice(0, 7)}-01`;
  const row = { base_salary: base, dearness_allowance: 0, house_rent_allowance: 0, transport_allowance: 0,
    special_allowance: 0, professional_tax: 0, provident_fund_employee: 0, total_salary: base };

  const { data: open, error } = await supabase.from('salary_structure').select('*')
    .eq('employee_id', employeeId).is('effective_to', null)
    .order('effective_from', { ascending: false }).limit(1).maybeSingle();
  if (error) throw error;

  if (open && String(open.effective_from).slice(0, 10) >= monthStart) {
    const { data, error: upErr } = await supabase.from('salary_structure').update(row).eq('id', open.id).select().single();
    if (upErr) throw upErr;
    return data;
  }
  if (open) {
    const { error: closeErr } = await supabase.from('salary_structure')
      .update({ effective_to: addDays(monthStart, -1) }).eq('id', open.id);
    if (closeErr) throw closeErr;
  }
  const effectiveFrom = open ? monthStart : (startFrom ? String(startFrom).slice(0, 10) : monthStart);
  const { data, error: insErr } = await supabase.from('salary_structure')
    .insert({ employee_id: employeeId, effective_from: effectiveFrom, ...row }).select().single();
  if (insErr) throw insErr;
  return data;
}

const EMPLOYEE_EDITABLE = ['name', 'email', 'phone', 'department', 'designation', 'employment_type',
  'joining_date', 'base_salary', 'track_attendance', 'primary_device_id', 'is_active', 'privilege',
  'card_number', 'password', 'overtime_eligible'];
const stripSecrets = (e) => { if (!e) return e; const { password, ...rest } = e; return rest; };

/**
 * base_salary on the employee row can be stale (older imports); the salary history is what
 * payroll uses. Show the current salary from the history so screens and slips agree.
 */
async function withCurrentSalary(rows) {
  if (!rows.length) return rows;
  const ids = rows.map((r) => r.id);
  const { data, error } = await supabase.from('salary_structure')
    .select('employee_id, base_salary, effective_from').in('employee_id', ids).is('effective_to', null);
  if (error) return rows; // never block the list on this
  const current = {};
  for (const s of data || []) {
    const prev = current[s.employee_id];
    if (!prev || String(s.effective_from) > String(prev.effective_from)) current[s.employee_id] = s;
  }
  return rows.map((r) => (current[r.id] ? { ...r, base_salary: Number(current[r.id].base_salary) } : r));
}

// Helper to push a command to all active devices (or a specific primary device)
const pushToAllDevices = async (commandType, payload, primaryDeviceId = null) => {
  try {
    let query = supabase.from('devices').select('id').eq('is_active', true);
    
    // If a primary device is assigned, ONLY push to that device
    if (primaryDeviceId) {
      query = query.eq('id', primaryDeviceId);
    }
    
    const { data: devices } = await query;
      
    if (!devices || devices.length === 0) return;
    
    const commands = devices.map(device => ({
      device_id: device.id,
      command_type: commandType,
      payload: { transport: 'lan', ...payload },
      priority: 5,
      status: 'pending'
    }));
    
    await supabase.from('device_commands').insert(commands);
  } catch (err) {
    console.error(`Failed to push command to devices: ${err.message}`);
  }
};

// Put employees on a fingerprint device, or take them off it — explicit admin actions.
// POST /api/employees/device-push   { employee_ids: [], device_id?, action: 'add' | 'remove' }
// device_id defaults to each employee's own device. The office agent carries the command out.
exports.devicePush = async (req, res) => {
  try {
    const { employee_ids: ids, device_id: deviceId = null, action = 'add' } = req.body || {};
    if (!Array.isArray(ids) || !ids.length || ids.length > 500) return res.status(400).json({ success: false, error: 'Choose 1–500 employees' });
    if (!['add', 'remove'].includes(action)) return res.status(400).json({ success: false, error: 'action must be add or remove' });

    const [{ data: emps, error }, { data: devices, error: devErr }] = await Promise.all([
      supabase.from('employees').select('id, enroll_number, name, privilege, card_number, password, primary_device_id').in('id', ids),
      supabase.from('devices').select('id, name, is_active'),
    ]);
    if (error) throw error;
    if (devErr) throw devErr;
    const active = new Map((devices || []).filter((d) => d.is_active !== false).map((d) => [d.id, d]));
    if (deviceId && !active.has(deviceId)) return res.status(400).json({ success: false, error: 'That device is not active' });

    const commands = [];
    const skipped = [];
    for (const e of emps || []) {
      const target = deviceId || e.primary_device_id;
      if (!target || !active.has(target)) { skipped.push(e.name); continue; }
      commands.push({
        device_id: target,
        command_type: action === 'add' ? 'add_user' : 'delete_user',
        payload: action === 'add'
          ? { transport: 'lan', enroll_number: e.enroll_number, name: e.name, privilege: e.privilege || 0, cardNumber: e.card_number || '0', password: e.password || '' }
          : { transport: 'lan', enroll_number: e.enroll_number },
        priority: 5,
        status: 'pending',
      });
    }
    if (commands.length) {
      const { error: insErr } = await supabase.from('device_commands').insert(commands);
      if (insErr) throw insErr;
    }
    res.json({ success: true, queued: commands.length, skipped });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
};

// Get all employees
exports.getAllEmployees = async (req, res) => {
  try {
    const { department, is_active } = req.query;

    // A fresh query per page (the builder is mutable); id breaks ties so pages never overlap.
    const data = await fetchAll(() => {
      let query = supabase.from('employees').select('*').eq('is_deleted', false).order('name').order('id');
      if (department) query = query.eq('department', department);
      if (is_active !== undefined) query = query.eq('is_active', is_active === 'true');
      return query;
    });

    res.json({
      success: true,
      count: data.length,
      data: (await withCurrentSalary(data)).map(stripSecrets)
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
};

// Get employee by ID
exports.getEmployeeById = async (req, res) => {
  try {
    const { id } = req.params;

    const { data, error } = await supabase
      .from('employees')
      .select('*')
      .eq('id', id)
      .eq('is_deleted', false)
      .single();

    if (error) throw error;
    if (!data) return res.status(404).json({ success: false, error: 'Employee not found' });

    res.json({
      success: true,
      data: stripSecrets((await withCurrentSalary([data]))[0])
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
};

// Create new employee
exports.createEmployee = async (req, res) => {
  try {
    const { 
      enroll_number, 
      name, 
      email, 
      phone,
      base_salary, 
      department, 
      designation,
      employment_type,
      joining_date,
      privilege,
      card_number,
      password,
      primary_device_id,
      overtime_eligible
    } = req.body;

    // Validate required fields
    if (!enroll_number || !name || !base_salary) {
      return res.status(400).json({
        success: false,
        error: 'Missing required fields: enroll_number, name, base_salary'
      });
    }

    const { data, error } = await supabase
      .from('employees')
      .insert({
        enroll_number,
        name,
        email,
        phone,
        base_salary,
        department,
        designation,
        employment_type: employment_type || 'full-time',
        joining_date,
        privilege: privilege || 0,
        card_number: card_number || '0',
        password: password || '',
        is_active: true,
        is_deleted: false,
        primary_device_id: primary_device_id || null,
        overtime_eligible: overtime_eligible !== undefined ? overtime_eligible : true
      })
      .select()
      .single();

    if (error) throw error;

    // Without a salary structure payroll would skip this employee.
    await setSalary(data.id, data.base_salary, { startFrom: data.joining_date });

    // Dispatch to devices (only to primary if set)
    await pushToAllDevices('add_user', {
      enroll_number: data.enroll_number,
      name: data.name,
      privilege: data.privilege || 0,
      cardNumber: data.card_number || '0',
      password: data.password || ''
    }, data.primary_device_id);

    res.status(201).json({
      success: true,
      message: 'Employee created successfully',
      data: stripSecrets(data)
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
};

// Update employee
exports.updateEmployee = async (req, res) => {
  try {
    const { id } = req.params;
    // enroll_number is fixed: changing it would disconnect the employee from all punches.
    const updates = pick(req.body, EMPLOYEE_EDITABLE);
    if (!Object.keys(updates).length) {
      return res.status(400).json({ success: false, error: 'No editable fields provided' });
    }
    if (updates.base_salary !== undefined && !(Number(updates.base_salary) >= 0)) {
      return res.status(400).json({ success: false, error: 'base_salary must be a number ≥ 0' });
    }

    const { data, error } = await supabase
      .from('employees')
      .update(updates)
      .eq('id', id)
      .select()
      .single();

    if (error) throw error;

    // Salary change applies from this month; earlier months keep the old salary.
    if (updates.base_salary !== undefined) await setSalary(id, updates.base_salary);

    // Clearing the primary device must never broadcast an enrolment to every device.
    if (updates.primary_device_id !== null
      && (updates.name || updates.privilege !== undefined || updates.card_number || updates.password || updates.primary_device_id !== undefined)) {
      await pushToAllDevices('add_user', {
        enroll_number: data.enroll_number,
        name: data.name,
        privilege: data.privilege || 0,
        cardNumber: data.card_number || '0',
        password: data.password || ''
      }, data.primary_device_id);
    }

    res.json({
      success: true,
      message: 'Employee updated successfully',
      data: stripSecrets(data)
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
};

// Delete employee (soft delete)
exports.deleteEmployee = async (req, res) => {
  try {
    const { id } = req.params;

    const { data, error } = await supabase
      .from('employees')
      .update({ is_deleted: true, is_active: false })
      .eq('id', id)
      .select()
      .single();

    if (error) throw error;
    
    // Company-list removal is database-only. Physical enrollment management
    // must be an explicit, device-scoped action.

    res.json({
      success: true,
      message: 'Employee archived. Attendance history and device enrollments retained.',
      data
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
};

// Get salary structure
exports.getSalaryStructure = async (req, res) => {
  try {
    const { id } = req.params;

    // ?all=1 → every salary this employee has had, newest first (salary history)
    if (req.query.all) {
      const { data: all, error: allErr } = await supabase.from('salary_structure').select('*')
        .eq('employee_id', id).order('effective_from', { ascending: false });
      if (allErr) throw allErr;
      return res.json({ success: true, data: all || [] });
    }

    const { data, error } = await supabase
      .from('salary_structure')
      .select('*')
      .eq('employee_id', id)
      .is('effective_to', null)
      .order('effective_from', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error && error.code !== 'PGRST116') throw error;

    res.json({
      success: true,
      data: data || null
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
};

// Create/Update salary structure
exports.updateSalaryStructure = async (req, res) => {
  try {
    const { id } = req.params;
    const { base_salary } = req.body;

    if (!(Number(base_salary) >= 0)) return res.status(400).json({ success: false, error: 'base_salary must be a number ≥ 0' });
    const data = await setSalary(id, base_salary);

    // Keep employees.base_salary in sync so the list page matches the salary tab
    await supabase
      .from('employees')
      .update({ base_salary })
      .eq('id', id);

    res.status(201).json({
      success: true,
      message: 'Salary structure updated successfully',
      data
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
};

// Device review replaces the former all-device push/delete sync.
exports.syncEmployees = require('./employee-device.controller').review;
