const ZKLib = require('node-zklib');

let readingDevice = false;

function cleanName(value) {
  return String(value || '').replace(/[\x00-\x1F\x7F]/g, '').trim();
}

function compareEmployees(employees, users, deviceId) {
  const currentEmployees = employees.filter((employee) => employee.is_deleted !== true);
  const known = new Map(currentEmployees.map((employee) => [Number(employee.enroll_number), employee]));
  const archived = new Map(employees.filter((employee) => employee.is_deleted === true).map((employee) => [Number(employee.enroll_number), employee]));
  const enrolled = new Map();
  let invalidRecords = 0;
  for (const user of users) {
    const raw = String(user.userId ?? '').replace(/\0/g, '').trim();
    const number = Number(raw);
    if (!/^\d+$/.test(raw) || !Number.isSafeInteger(number) || number <= 0 || number >= 65535 || enrolled.has(number)) {
      invalidRecords++;
      continue;
    }
    enrolled.set(number, {
      enroll_number: number,
      device_name: cleanName(user.name) || '(Unnamed on device)',
      device_uid: user.uid,
      privilege: Number(user.role) || 0,
      card_number: String(user.cardno || '0'),
    });
  }
  const onDevice = [...enrolled.values()].map((user) => {
    const employee = known.get(user.enroll_number);
    const previous = archived.get(user.enroll_number);
    return {
      ...user,
      id: employee?.id || null,
      name: employee?.name || previous?.name || user.device_name,
      in_database: !!employee,
      department: employee?.department || '',
      primary_device_id: employee?.primary_device_id || null,
      name_differs: !!employee && cleanName(employee.name) !== user.device_name,
      is_archived: !employee && !!previous,
      archived_id: !employee ? previous?.id || null : null,
      assigned_elsewhere: !!employee?.primary_device_id && employee.primary_device_id !== deviceId,
    };
  }).sort((a, b) => a.enroll_number - b.enroll_number);
  const missing = currentEmployees.filter((employee) => employee.primary_device_id === deviceId && !enrolled.has(Number(employee.enroll_number)))
    .map((employee) => ({ ...employee, assigned_here: employee.primary_device_id === deviceId }))
    .sort((a, b) => Number(b.assigned_here) - Number(a.assigned_here) || a.name.localeCompare(b.name));
  return { onDevice, missing, deviceOnly: onDevice.filter((user) => !user.in_database), invalidRecords };
}

async function readDeviceUsers(device) {
  if (readingDevice) {
    const error = new Error('Another device is being read. Wait for it to finish, then try again.');
    error.status = 409;
    throw error;
  }
  readingDevice = true;
  const zk = new ZKLib(device.ip_address, Number(device.port) || 4370, 15000, 0);
  let timer;
  try {
    const users = await Promise.race([
      (async () => {
        await zk.createSocket();
        const info = await zk.getInfo();
        const result = await zk.getUsers();
        if (result?.err) throw result.err;
        const records = result?.data ?? result;
        if (!Array.isArray(records)) throw new Error('The device returned an unreadable employee list');
        if (Number.isInteger(info?.userCounts) && info.userCounts !== records.length) {
          throw new Error(`Incomplete employee list: device reports ${info.userCounts} users but returned ${records.length}. Please read the device again.`);
        }
        return records;
      })(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Timed out reading employees from the device')), 60000);
      }),
    ]);
    return users;
  } catch (error) {
    const wrapped = new Error(error.message || error.err?.message || 'Could not read employees from this device');
    wrapped.status = 502;
    throw wrapped;
  } finally {
    clearTimeout(timer);
    try { await zk.disconnect(); } catch (_) { /* Socket may already be closed. */ }
    readingDevice = false;
  }
}

module.exports = { compareEmployees, readDeviceUsers };
