const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const guard = require('../agent/src/task-guard');
const { validateRange } = require('../machines/src/utils/date-range');
process.env.TZ = 'Asia/Kolkata';

function fixture(options = {}) {
  const writes = [];
  const dates = [];
  const supabase = { from(table) {
    let mutation, rows, date;
    const q = {
      select() { return this; }, eq(key, value) { if (key === 'work_date') date = value; return this; },
      gte() { return this; }, lte() { return this; }, order() { return this; }, neq() { return this; }, limit() { return this; },
      single() { return this; }, maybeSingle() { return this; }, range() { return this; },
      update(value) { mutation = value; return this; }, upsert(value) { rows = value; return this; },
      then(resolve, reject) {
        let data = [], error = null;
        if (table === 'devices') data = mutation ? [] : options.devices ?? { last_sync: '2026-11-13T17:00:00Z' };
        if (table === 'employees') { dates.push(date); data = options.employees ?? []; }
        if (table === 'attendance_rules') data = options.rules ?? null;
        if (table === 'raw_punches' && !rows) data = options.punches ?? [];
        if (table === 'holidays') data = null;
        if (table === 'daily_attendance' && rows) writes.push({ table, rows });
        if (table === 'raw_punches' && rows) {
          writes.push({ table, rows });
          data = options.duplicates ? [] : rows;
          if (options.failStorage) error = { message: 'database unavailable' };
        }
        if (mutation) writes.push({ table, mutation });
        if (table === options.failRead) error = { message: 'read unavailable' };
        return Promise.resolve({ data, error }).then(resolve, reject);
      },
    }; return q;
  } };
  const context = { module: { exports: {} }, console, Date, Map, Set, setImmediate,
    require(name) {
      if (name === '@supabase/supabase-js') return { createClient: () => supabase };
      if (name === './config') return { supabase: {} };
      if (name === './logger') return new Proxy({}, { get: () => () => {} });
      throw new Error(name);
    },
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../agent/src/sync-service.js'), 'utf8'), context);
  return { service: context.module.exports, writes, dates };
}

test('timer guard releases after completion and failure, and skips overlaps', async () => {
  const run = guard(); let finish;
  const first = run(() => new Promise(resolve => { finish = resolve; }));
  assert.equal(await run(() => assert.fail('overlap')), false);
  finish(); assert.equal(await first, true);
  await assert.rejects(run(() => { throw new Error('failure'); }));
  assert.equal(await run(async () => {}), true);
});
test('date range rejects impossible, incomplete, and reversed ranges', () => {
  validateRange('2024-02-29', '2024-03-01');
  for (const [a,b] of [['2026-02-29','2026-03-01'], ['2026-11-31','2026-12-01'], ['', '2026-11-14'], ['2026-11-15','2026-11-14']]) {
    assert.throws(() => validateRange(a,b), { status: 400 });
  }
});
test('null timestamps stay invalid and midnight remains the local date', () => {
  const { service } = fixture();
  assert.equal(service.toLocalISOString(null), null);
  assert.equal(service.toLocalISOString('2026-11-14T00:15:00'), '2026-11-14 00:15:00');
});
test('duplicate inserts report zero new records', async () => {
  const { service } = fixture({ duplicates: true });
  assert.equal(await service._insertPunchBatch([{ deviceUserId: '123', recordTime: '2026-11-14T09:00:00' }], 'factory'), 0);
});
test('storage failure is propagated and never advances the checkpoint', async () => {
  const { service, writes } = fixture({ failStorage: true });
  const zk = { getAttendances: async () => [{ deviceUserId: '123', recordTime: '2026-11-14T00:15:00' }] };
  await assert.rejects(service.syncAttendanceIncremental(zk, 2, 'factory'), /storage failed/);
  assert.equal(writes.filter(w => w.table === 'devices').length, 0);
});
test('manual range includes early morning and does not advance automatic checkpoint', async () => {
  const { service, writes } = fixture();
  const zk = { getAttendances: async () => [{ deviceUserId: '123', recordTime: '2026-11-14T00:15:00' }] };
  assert.equal(await service.syncAttendance(zk, 2, 'factory', '2026-11-14', '2026-11-14'), 1);
  assert.equal(writes.find(w => w.table === 'raw_punches').rows[0].punch_time, '2026-11-14 00:15:00');
  assert.equal(writes.some(w => w.mutation?.last_sync), false);
});
test('computation read failure prevents checkpoint advancement', async () => {
  const { service, writes } = fixture({ failRead: 'attendance_rules' });
  const zk = { getAttendances: async () => [{ deviceUserId: '123', recordTime: '2026-11-14T00:15:00' }] };
  await assert.rejects(service.syncAttendanceIncremental(zk, 2, 'factory'));
  assert.equal(writes.some(w => w.mutation?.last_sync), false);
});
test('successful empty fetch advances checkpoint; offline fetch does not', async () => {
  const { service, writes } = fixture();
  await service.syncAttendanceIncremental({ getAttendances: async () => [] }, 2, 'factory');
  assert.equal(writes.filter(w => w.mutation?.last_sync).length, 1);
  await assert.rejects(service.syncAttendanceIncremental({ getAttendances: async () => { throw new Error('offline'); } }, 2, 'factory'));
  assert.equal(writes.filter(w => w.mutation?.last_sync).length, 1);
});

test('agent marks lateness using each employee’s device cutoff or company grace', async () => {
  const { service, writes } = fixture({
    rules: { shift_start: '09:00:00', grace_period_minutes: 15 },
    devices: [
      { id: 'factory', shift_start: '09:00:00', late_after: '09:10:00' },
      { id: 'office', shift_start: '10:00:00', late_after: '10:10:00' },
      { id: 'legacy', shift_start: '09:00:00' },
    ],
    employees: ['factory', 'office', 'legacy', 'factory'].map((id, index) => ({ enroll_number: index + 1, primary_device_id: id })),
    punches: ['09:10:01', '10:10:00', '09:11:00', '09:10:00'].map((time, index) => ({
      enroll_number: index + 1, punch_time: `2026-11-13 ${time}`,
    })),
  });
  await service.computeDailyAttendance('2026-11-13');
  const rows = writes.find((write) => write.table === 'daily_attendance').rows;
  assert.equal(rows.length, 4);
  assert.equal(rows[0].is_late, true);
  assert.equal(rows[0].late_by_mins, 10);
  assert.equal(rows[1].is_late, false);
  assert.equal(rows[2].is_late, false);
  assert.equal(rows[3].is_late, false);
});

test('ordinary employee removal never queues physical device deletion', async () => {
  const touched = []; let mutation;
  const controller = { exports: {} };
  const supabase = { from(table) {
    touched.push(table);
    return { update(value) { mutation = value; return this; }, eq() { return this; }, select() { return this; },
      single: async () => ({ data: { id: 'employee', enroll_number: 123 }, error: null }),
    };
  } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../machines/src/controllers/employees.controller.js'), 'utf8'), {
    exports: controller.exports, console,
    require(name) { if (name.includes('config/supabase')) return { supabase }; if (name.includes('employee-device.controller')) return { review() {} }; if (name.includes('utils/attendance-utils')) return require('../machines/src/utils/attendance-utils'); throw new Error(name); },
  });
  let result;
  await controller.exports.deleteEmployee({ params: { id: 'employee' } }, { json(value) { result = value; }, status() { return this; } });
  assert.equal(result.success, true);
  assert.deepEqual(touched, ['employees']);
  assert.equal(mutation.is_deleted, true);
  assert.equal(mutation.is_active, false);
});

test('command execution requires an atomic pending claim', async () => {
  const context = { module: { exports: {} }, console };
  let hardwareCalls = 0;
  const supabase = { from() {
    let claiming = false;
    return { select() { return this; }, eq() { return this; }, not() { return this; }, or() { return this; }, order() { return this; }, limit() { return this; },
      update() { claiming = true; return this; },
      then(resolve, reject) { return Promise.resolve({ data: claiming ? [] : [{ id: 'cmd', command_type: 'restart', device_id: 'factory', payload: { transport: 'lan' }, devices: { machine_id: 2 } }], error: null }).then(resolve, reject); },
    };
  } };
  context.require = name => {
    if (name === './sync-service') return { supabase, logSync: async () => {}, updateDeviceStatus: async () => {} };
    if (name === './logger') return new Proxy({}, { get: () => () => {} });
    throw new Error(name);
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../agent/src/command-processor.js'), 'utf8'), context);
  await context.module.exports.processCommands({ restartDevice: async () => { hardwareCalls++; } });
  assert.equal(hardwareCalls, 0);
});
