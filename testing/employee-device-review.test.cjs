const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { compareEmployees } = require('../machines/src/services/device-employee-review');

const employees = [
  { id: 'a', enroll_number: 10, name: 'Alice', primary_device_id: 'factory', is_deleted: false },
  { id: 'b', enroll_number: 20, name: 'Bob', primary_device_id: 'office', is_deleted: false },
  { id: 'c', enroll_number: 30, name: 'Carol', primary_device_id: 'factory', is_deleted: false },
];
const users = [{ userId: '10', uid: 1, name: 'ALICE' }, { userId: '99', uid: 2, name: 'Device only' }];

function load(relative, requireMock) {
  const context = { exports: {}, require: requireMock, setTimeout, clearTimeout, Date, Map, Set };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, relative), 'utf8'), context);
  return context.exports;
}

function controllerFixture() {
  const state = { employees: structuredClone(employees), users: structuredClone(users), updates: [], reads: 0 };
  const supabase = { from(table) {
    let rows = table === 'devices' ? [{ id: 'factory', name: 'Factory', is_active: true, ip_address: '127.0.0.1' }] : state.employees;
    let mutation;
    let insertion;
    const query = {
      select() { return this; }, order() { return this; }, range() { return this; },
      eq(key, value) { rows = rows.filter((row) => row[key] === value); return this; },
      in(key, values) { rows = rows.filter((row) => values.includes(row[key])); return this; },
      update(values) { mutation = values; return this; },
      insert(values) { insertion = values; return this; },
      maybeSingle() { return Promise.resolve({ data: rows[0] || null, error: null }); },
      then(resolve, reject) {
        if (insertion) {
          if (state.failEnrollment === insertion.enroll_number) return Promise.resolve({ data: null, error: { message: 'Import rejected' } }).then(resolve, reject);
          const row = { id: `new-${insertion.enroll_number}`, ...insertion };
          state.employees.push(row); rows = [row];
          state.updates.push({ table, insertion });
        }
        if (mutation) { state.updates.push({ table, ids: rows.map((r) => r.id), mutation }); rows.forEach((r) => Object.assign(r, mutation)); }
        return Promise.resolve({ data: rows, error: null }).then(resolve, reject);
      },
    };
    return query;
  } };
  const controller = load('../machines/src/controllers/employee-device.controller.js', (name) => {
    if (name === 'node:crypto') return require(name);
    if (name.includes('config/supabase')) return { supabase };
    if (name.includes('device-employee-review')) return { compareEmployees, readDeviceUsers: async () => { state.reads++; return state.users; } };
    throw new Error(`Unexpected dependency ${name}`);
  });
  const call = async (handler, body, params = {}) => {
    const result = { status: 200 };
    await controller[handler]({ body, params }, {
      status(code) { result.status = code; return this; },
      json(value) { result.body = value; return this; },
    });
    return result;
  };
  return { state, call };
}

test('comparison scopes missing employees to the selected device', () => {
  const result = compareEmployees(employees, users, 'factory');
  assert.equal(result.onDevice.length, 2);
  assert.equal(result.onDevice[0].id, 'a');
  assert.equal(result.onDevice[0].name_differs, true);
  assert.equal(result.deviceOnly[0].enroll_number, 99);
  assert.deepEqual(result.missing.map((e) => e.id), ['c']);
  assert.equal(result.missing[0].assigned_here, true);
});

test('invalid and duplicate device IDs are reported instead of permitting removal', async () => {
  const { state, call } = controllerFixture();
  state.users.push({ userId: '10', name: 'Duplicate' }, { userId: '20bad', name: 'Invalid' });
  const review = await call('review', { deviceId: 'factory' });
  assert.equal(review.body.invalidRecords, 2);
  const removal = await call('removeMissing', { employeeIds: ['c'] }, { reviewId: review.body.reviewId });
  assert.equal(removal.status, 400);
  assert.equal(state.updates.length, 0);
});

test('review requires exactly one device and does not mutate data', async () => {
  const { state, call } = controllerFixture();
  assert.equal((await call('review', {})).status, 400);
  assert.equal((await call('review', { deviceId: 'factory', deviceIds: ['factory', 'office'] })).status, 400);
  const review = await call('review', { deviceId: 'factory' });
  assert.equal(review.status, 200);
  assert.equal(state.reads, 1);
  assert.equal(state.updates.length, 0);
});

test('database removal archives only selected missing IDs and never touches device commands', async () => {
  const { state, call } = controllerFixture();
  const review = await call('review', { deviceId: 'factory' });
  const removal = await call('removeMissing', { employeeIds: ['c'] }, { reviewId: review.body.reviewId });
  assert.equal(removal.status, 200);
  assert.equal(state.reads, 2);
  assert.equal(state.updates.length, 1);
  assert.equal(state.updates[0].table, 'employees');
  assert.deepEqual(Array.from(state.updates[0].ids), ['c']);
  assert.equal(state.employees.find((e) => e.id === 'b').is_deleted, false);
  assert.equal(state.employees.find((e) => e.id === 'c').is_deleted, true);
  assert.equal((await call('removeMissing', { employeeIds: ['c'] }, { reviewId: review.body.reviewId })).status, 409);
});

test('removal rejects enrolled IDs, unknown reviews, and employees enrolled after preview', async () => {
  const { state, call } = controllerFixture();
  const review = await call('review', { deviceId: 'factory' });
  const params = { reviewId: review.body.reviewId };
  assert.equal((await call('removeMissing', { employeeIds: ['a'] }, params)).status, 400);
  assert.equal((await call('removeMissing', { employeeIds: ['b'] }, params)).status, 400);
  assert.equal((await call('removeMissing', { employeeIds: ['c'] }, { reviewId: 'expired' })).status, 409);
  state.users.push({ userId: '30', uid: 3, name: 'Carol' });
  assert.equal((await call('removeMissing', { employeeIds: ['c'] }, params)).status, 409);
  assert.equal(state.updates.length, 0);
});

test('employees belonging to another device are never import candidates', () => {
  const result = compareEmployees(employees, [...users, { userId: '20', uid: 3, name: 'Bob' }], 'factory');
  assert.equal(result.onDevice.find((row) => row.enroll_number === 20).assigned_elsewhere, true);
  assert.deepEqual(result.deviceOnly.map((row) => row.enroll_number), [99]);
  assert.equal(result.missing.some((row) => row.id === 'b'), false);
});

test('adding a device-only employee uses server data and only the selected device', async () => {
  const { state, call } = controllerFixture();
  const review = await call('review', { deviceId: 'factory' });
  const result = await call('addDeviceOnly', { enrollNumbers: [99], name: 'Client spoof', deviceId: 'office' }, { reviewId: review.body.reviewId });
  assert.equal(result.status, 200);
  assert.equal(result.body.added.length, 1);
  const created = state.employees.find((row) => row.enroll_number === 99);
  assert.equal(created.name, 'Device only');
  assert.equal(created.primary_device_id, 'factory');
  assert.equal(created.base_salary, 0);
  assert.equal(state.updates.length, 1);
  assert.equal(state.updates[0].table, 'employees');
});

test('archived employees are restored without losing existing salary details', async () => {
  const { state, call } = controllerFixture();
  state.employees.push({ id: 'archived-99', enroll_number: 99, name: 'Original name', base_salary: 9000, is_deleted: true, primary_device_id: 'factory' });
  const review = await call('review', { deviceId: 'factory' });
  assert.equal(review.body.deviceOnly[0].is_archived, true);
  const result = await call('addDeviceOnly', { enrollNumbers: [99] }, { reviewId: review.body.reviewId });
  assert.equal(result.body.added.length, 1);
  assert.equal(state.employees.filter((row) => row.enroll_number === 99).length, 1);
  assert.equal(state.employees.find((row) => row.id === 'archived-99').base_salary, 9000);
  assert.equal(state.employees.find((row) => row.id === 'archived-99').is_deleted, false);
});

test('imports reject forged, expired and stale selections without database changes', async () => {
  const { state, call } = controllerFixture();
  const review = await call('review', { deviceId: 'factory' });
  const params = { reviewId: review.body.reviewId };
  assert.equal((await call('addDeviceOnly', { enrollNumbers: [20] }, params)).status, 400);
  assert.equal((await call('addDeviceOnly', { enrollNumbers: [99] }, { reviewId: 'old' })).status, 409);
  state.employees.push({ id: 'external-99', enroll_number: 99, name: 'Added elsewhere', is_deleted: false, primary_device_id: 'office' });
  assert.equal((await call('addDeviceOnly', { enrollNumbers: [99] }, params)).status, 409);
  assert.equal(state.updates.length, 0);
});

test('a failed import is reported instead of claimed as a success', async () => {
  const { state, call } = controllerFixture();
  state.failEnrollment = 99;
  const review = await call('review', { deviceId: 'factory' });
  const result = await call('addDeviceOnly', { enrollNumbers: [99] }, { reviewId: review.body.reviewId });
  assert.equal(result.body.success, false);
  assert.equal(result.body.failed.length, 1);
  assert.equal(result.body.added.length, 0);
});
