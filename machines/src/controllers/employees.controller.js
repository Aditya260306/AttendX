const { supabase } = require('../config/supabase');
const { pick } = require('../utils/attendance-utils');

const EMPLOYEE_EDITABLE = ['name', 'email', 'phone', 'department', 'designation', 'employment_type',
  'joining_date', 'base_salary', 'track_attendance', 'primary_device_id', 'is_active', 'privilege',
  'card_number', 'password', 'overtime_eligible'];
const stripSecrets = (e) => { if (!e) return e; const { password, ...rest } = e; return rest; };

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

// Get all employees
exports.getAllEmployees = async (req, res) => {
  try {
    const { department, is_active } = req.query;

    let query = supabase
      .from('employees')
      .select('*')
      .eq('is_deleted', false)
      .order('name');

    if (department) query = query.eq('department', department);
    if (is_active !== undefined) query = query.eq('is_active', is_active === 'true');

    const { data, error } = await query;

    if (error) throw error;

    res.json({
      success: true,
      count: data.length,
      data: (data || []).map(stripSecrets)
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
      data: stripSecrets(data)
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
      data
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

    // If base_salary changed, keep salary_structure in sync
    if (updates.base_salary !== undefined) {
      const baseSalary = Number(updates.base_salary);

      // Get current active salary structure
      const { data: existing } = await supabase
        .from('salary_structure')
        .select('*')
        .eq('employee_id', id)
        .is('effective_to', null)
        .single();

      if (existing) {
        // Update the existing active row — preserve deductions, zero out allowances
        await supabase
          .from('salary_structure')
          .update({
            base_salary: baseSalary,
            dearness_allowance: 0,
            house_rent_allowance: 0,
            transport_allowance: 0,
            special_allowance: 0,
            total_salary: baseSalary
          })
          .eq('id', existing.id);
      } else {
        // No structure yet — create one from scratch
        await supabase
          .from('salary_structure')
          .insert({
            employee_id: id,
            effective_from: new Date().toISOString().split('T')[0],
            base_salary: baseSalary,
            dearness_allowance: 0,
            house_rent_allowance: 0,
            transport_allowance: 0,
            special_allowance: 0,
            professional_tax: 0,
            provident_fund_employee: 0,
            total_salary: baseSalary
          });
      }
    }

    // If the core fields or primary device were updated, dispatch to devices
    if (updates.name || updates.privilege !== undefined || updates.card_number || updates.password || updates.primary_device_id !== undefined) {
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
      data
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

    const { data, error } = await supabase
      .from('salary_structure')
      .select('*')
      .eq('employee_id', id)
      .is('effective_to', null)
      .single();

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

    // First, mark old structure as inactive
    await supabase
      .from('salary_structure')
      .update({ effective_to: new Date().toISOString().split('T')[0] })
      .eq('employee_id', id)
      .is('effective_to', null);

    // Create new structure — total_salary = base_salary only (no allowances)
    const { data, error } = await supabase
      .from('salary_structure')
      .insert({
        employee_id: id,
        effective_from: new Date().toISOString().split('T')[0],
        base_salary,
        dearness_allowance: 0,
        house_rent_allowance: 0,
        transport_allowance: 0,
        special_allowance: 0,
        professional_tax: 0,         // no deductions at BSIPL
        provident_fund_employee: 0,
        total_salary: base_salary  // single source of truth — no allowances
      })
      .select()
      .single();

    if (error) throw error;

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
