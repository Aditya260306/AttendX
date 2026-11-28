const { randomUUID } = require('node:crypto');
const { supabase } = require('../config/supabase');
const { compareEmployees, readDeviceUsers } = require('../services/device-employee-review');

const reviews = new Map();
const REVIEW_TTL = 15 * 60 * 1000;

async function getDevice(id) {
  const { data, error } = await supabase.from('devices')
    .select('id, name, machine_id, ip_address, port, is_active').eq('id', id).maybeSingle();
  if (error) throw error;
  if (!data || !data.is_active || !data.ip_address) {
    const failure = new Error('Select an active device with a configured IP address');
    failure.status = 400;
    throw failure;
  }
  return data;
}

async function getEmployees(includeArchived = false) {
  const employees = [];
  for (let offset = 0; ; offset += 1000) {
    let query = supabase.from('employees')
      .select('id, enroll_number, name, department, primary_device_id, is_active, is_deleted');
    if (!includeArchived) query = query.eq('is_deleted', false);
    const { data, error } = await query.order('enroll_number').range(offset, offset + 999);
    if (error) throw error;
    employees.push(...data);
    if (data.length < 1000) return employees;
  }
}

exports.review = async (req, res) => {
  try {
    const { deviceId, deviceIds } = req.body;
    if (typeof deviceId !== 'string' || !deviceId || deviceIds !== undefined) {
      return res.status(400).json({ success: false, error: 'Choose exactly one device to review' });
    }
    const device = await getDevice(deviceId);
    const users = await readDeviceUsers(device);
    const employees = await getEmployees(true);
    const comparison = compareEmployees(employees, users, device.id);
    const now = Date.now();
    for (const [id, review] of reviews) if (now - review.createdAt > REVIEW_TTL) reviews.delete(id);
    while (reviews.size >= 50) reviews.delete(reviews.keys().next().value);
    const reviewId = randomUUID();
    reviews.set(reviewId, {
      deviceId: device.id, createdAt: now, invalidRecords: comparison.invalidRecords,
      missingIds: new Set(comparison.missing.map((employee) => employee.id)),
      deviceOnlyNumbers: new Set(comparison.deviceOnly.map((employee) => employee.enroll_number)),
    });
    res.json({ success: true, reviewId, checkedAt: new Date(now).toISOString(), device, ...comparison });
  } catch (error) {
    res.status(error.status || 500).json({ success: false, error: error.message });
  }
};

exports.addDeviceOnly = async (req, res) => {
  const review = reviews.get(req.params.reviewId);
  if (!review || Date.now() - review.createdAt > REVIEW_TTL) {
    return res.status(409).json({ success: false, error: 'This review expired. Read the device again before adding employees.' });
  }
  if (review.removing) return res.status(409).json({ success: false, error: 'A change is already in progress for this review' });
  const numbers = req.body.enrollNumbers;
  if (!Array.isArray(numbers) || !numbers.length || review.invalidRecords || numbers.some((number) => !review.deviceOnlyNumbers.has(number))) {
    return res.status(400).json({ success: false, error: 'Select only device-only employees from this review' });
  }
  review.removing = true;
  try {
    const device = await getDevice(review.deviceId);
    const comparison = compareEmployees(await getEmployees(true), await readDeviceUsers(device), device.id);
    const candidates = new Map(comparison.deviceOnly.map((employee) => [employee.enroll_number, employee]));
    if (comparison.invalidRecords || numbers.some((number) => !candidates.has(number))) {
      return res.status(409).json({ success: false, error: 'The employee list changed. Read the device again and review your selection.' });
    }
    const added = [];
    const failed = [];
    for (const number of new Set(numbers)) {
      const employee = candidates.get(number);
      const query = employee.is_archived
        ? supabase.from('employees').update({ is_deleted: false, is_active: true, primary_device_id: device.id })
          .eq('id', employee.archived_id).eq('is_deleted', true)
        : supabase.from('employees').insert({
          enroll_number: number, name: employee.name, primary_device_id: device.id,
          base_salary: 0, is_active: true, is_deleted: false, track_attendance: true,
          privilege: employee.privilege, card_number: employee.card_number,
        });
      const { data, error } = await query.select('id, name, enroll_number');
      if (error || !data?.length) failed.push({ enroll_number: number, error: error?.message || 'Employee changed during import; read the device again' });
      else added.push(...data);
    }
    reviews.delete(req.params.reviewId);
    res.json({ success: failed.length === 0, added, failed,
      message: `Added or restored ${added.length} employee(s) to ${device.name}.` });
  } catch (error) {
    res.status(error.status || 500).json({ success: false, error: error.message });
  } finally {
    review.removing = false;
  }
};

// Database-only removal with fresh selected-device membership validation.
exports.removeMissing = async (req, res) => {
  const review = reviews.get(req.params.reviewId);
  if (!review || Date.now() - review.createdAt > REVIEW_TTL) {
    return res.status(409).json({ success: false, error: 'This review expired. Read the device again before removing employees.' });
  }
  if (review.removing) return res.status(409).json({ success: false, error: 'This removal is already in progress' });
  const ids = req.body.employeeIds;
  if (!Array.isArray(ids) || !ids.length || ids.some((id) => !review.missingIds.has(id)) || review.invalidRecords) {
    return res.status(400).json({ success: false, error: 'Select only employees missing from a complete device review' });
  }
  review.removing = true;
  try {
    const device = await getDevice(review.deviceId);
    // Re-read before removal so a stale preview cannot remove someone now enrolled.
    const comparison = compareEmployees(await getEmployees(), await readDeviceUsers(device), device.id);
    const missing = new Set(comparison.missing.map((employee) => employee.id));
    if (comparison.invalidRecords || ids.some((id) => !missing.has(id))) {
      return res.status(409).json({ success: false, error: 'The employee list changed. Read the device again and review your selection.' });
    }
    const { data, error } = await supabase.from('employees')
      .update({ is_deleted: true, is_active: false }).in('id', [...new Set(ids)])
      .eq('is_deleted', false).eq('primary_device_id', device.id).select('id, name, enroll_number');
    if (error) throw error;
    reviews.delete(req.params.reviewId);
    res.json({ success: true, removed: data, message: `Removed ${data.length} employee(s) from the company list. Attendance history retained.` });
  } catch (error) {
    res.status(error.status || 500).json({ success: false, error: error.message });
  } finally {
    review.removing = false;
  }
};
