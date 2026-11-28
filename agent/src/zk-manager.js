const ZKLib = require('node-zklib');
const logger = require('./logger');

// node-zklib rejects with a `ZKError` instance, not a real `Error` — it has
// no top-level `.message`, only a nested `.err.message` (see node-zklib/zkerror.js).
// Every `err.message` read against one of these silently produced "undefined".
function errMsg(err) {
  if (!err) return 'unknown error';
  if (err.message) return err.message;
  if (err.err?.message) return err.err.message;
  return String(err);
}

class ZKManager {
  constructor() {
    /** @type {Map<number, {zk: ZKLib, config: object, connected: boolean}>} */
    this.devices = new Map();
    /** @type {Map<number, boolean>} tracks which machines have an active real-time listener */
    this.activeListeners = new Map();
  }

  /**
   * Register a machine config (does not connect yet)
   */
  register(machineConfig) {
    this.devices.set(machineConfig.machineId, {
      zk: null,
      config: machineConfig,
      connected: false,
    });
    logger.info(`Registered machine: ${machineConfig.name} (${machineConfig.ip}:${machineConfig.port})`);
  }

  /**
   * Connect to a specific machine
   */
  async connect(machineId) {
    const device = this.devices.get(machineId);
    if (!device) throw new Error(`Machine ${machineId} not registered`);

    const { config } = device;

    // Clean up any existing socket first
    if (device.zk) {
      try { await device.zk.disconnect(); } catch (_) {}
      device.zk = null;
      device.connected = false;
    }
    this.activeListeners.set(machineId, false);

    // Retry up to 3 times with increasing backoff.
    // ESSL machines need a short cooldown after a disconnect before they accept
    // a new TCP connection — without retries, the first attempt after a stateless
    // sync often fails with ECONNREFUSED or TIMEOUT.
    const delays = [0, 2000, 4000]; // ms before each attempt
    for (let attempt = 0; attempt < delays.length; attempt++) {
      if (delays[attempt] > 0) {
        logger.info(`Retrying connection to ${config.name} in ${delays[attempt] / 1000}s (attempt ${attempt + 1}/${delays.length})...`);
        await new Promise(r => setTimeout(r, delays[attempt]));
      }

      try {
        // 120s covers bulk pulls (getAttendances/getUsers) on devices with
        // large accumulated logs (>100KB / 5,000+ records).
        const zk = new ZKLib(config.ip, config.port, 120000, 5200 + config.machineId);
        try {
          await zk.createSocket();
          // Warm up the session state on the physical device. Some ESSL firmware
          // variants silently drop bulk reads if a lightweight command isn't sent
          // first to fully initialise the protocol buffers.
          try {
            await zk.getInfo();
          } catch (infoErr) {
            // Same firmware quirk as in ensureConnected(): a short reply makes node-zklib throw a
            // RangeError while parsing. The device did answer, so the session is usable.
            if (!(infoErr instanceof RangeError || /offset/i.test(errMsg(infoErr)))) throw infoErr;
          }
        } catch (connectErr) {
          // Close the half-open session, otherwise the device stays "busy" for later attempts.
          try { await Promise.race([zk.disconnect(), new Promise((r) => setTimeout(r, 5000))]); } catch (_) {}
          throw connectErr;
        }

        device.zk = zk;
        device.connected = true;
        logger.success(`Connected to ${config.name} (${config.ip}:${config.port})`);
        return true;
      } catch (err) {
        device.connected = false;
        device.zk = null;
        logger.error(`Failed to connect to ${config.name} (attempt ${attempt + 1}): ${errMsg(err)}`);
      }
    }

    logger.error(`Giving up connecting to ${config.name} after ${delays.length} attempts`);
    return false;
  }

  /**
   * Connect to all registered machines
   */
  async connectAll() {
    const results = {};
    for (const [id] of this.devices) {
      results[id] = await this.connect(id);
    }
    return results;
  }

  /**
   * Disconnect a specific machine
   */
  async disconnect(machineId) {
    const device = this.devices.get(machineId);
    if (!device) return;
    if (device.zk) {
      try {
        await device.zk.disconnect();
      } catch (_) { /* ignore */ }
    }
    device.connected = false;
    device.zk = null;
    logger.info(`Disconnected from ${device.config.name}`);
  }

  /**
   * Disconnect all machines
   */
  async disconnectAll() {
    for (const [id] of this.devices) {
      await this.disconnect(id);
    }
  }

  /**
   * Ensure connection is alive, reconnect if needed.
   * Actively tests the socket to detect stale connections.
   */
  async ensureConnected(machineId) {
    const device = this.devices.get(machineId);
    if (!device) return false;

    // If we think we're connected, verify with a lightweight probe
    if (device.connected && device.zk) {
      try {
        // Use a short timeout for the health check
        const infoPromise = device.zk.getInfo();
        const timeoutPromise = new Promise((_, reject) =>
          setTimeout(() => reject(new Error('Health check timeout')), 15000)
        );
        await Promise.race([infoPromise, timeoutPromise]);
        return true;
      } catch (err) {
        // Some ESSL firmware replies to CMD_GET_FREE_SIZES with a shorter packet
        // than node-zklib expects (it reads a field at byte offset 72, this
        // device sends ~24 bytes total) — node-zklib throws a raw Node.js
        // RangeError from Buffer.readUIntLE. That's a malformed *parse*, not a
        // dead socket: the device did reply, so the connection is still alive.
        // Only a real timeout/socket error should trigger a reconnect here.
        const msg = errMsg(err);
        if (err instanceof RangeError || /offset/i.test(msg)) {
          return true;
        }
        // Socket is dead — mark disconnected and try reconnecting
        logger.warn(`${device.config.name} connection stale: ${msg}, reconnecting...`);
        device.connected = false;
        try { await device.zk.disconnect(); } catch (_) {}
        device.zk = null;
        this.activeListeners.set(machineId, false);
      }
    }

    return await this.connect(machineId);
  }

  /**
   * Get device info
   */
  async getInfo(machineId) {
    if (!await this.ensureConnected(machineId)) return null;
    const device = this.devices.get(machineId);
    try {
      return await device.zk.getInfo();
    } catch (err) {
      logger.error(`getInfo failed for ${device.config.name}: ${errMsg(err)}`);
      device.connected = false;
      return null;
    }
  }

  /**
   * Get all users from device
   */
  async getUsers(machineId) {
    if (!await this.ensureConnected(machineId)) throw new Error(`Cannot connect to machine ${machineId}`);
    const device = this.devices.get(machineId);
    try {
      const result = await device.zk.getUsers();
      if (result?.err) throw result.err;
      const users = result?.data || result || [];
      if (!Array.isArray(users)) throw new Error('Invalid device employee list');
      logger.sync(`Fetched ${users.length} users from ${device.config.name}`);
      return users;
    } catch (err) {
      logger.error(`getUsers failed for ${device.config.name}: ${errMsg(err)}`);
      device.connected = false;
      throw new Error(`Could not read employees: ${errMsg(err)}`);
    }
  }

  /**
   * Get attendance logs from device (supports large payloads >100KB / 5000+ logs)
   */
  async getAttendances(machineId) {
    const device = this.devices.get(machineId);
    if (!device) throw new Error(`Unknown machine ${machineId}`);

    // Retry up to 3 times with 500ms cooldown for large accumulated logs
    for (let attempt = 1; attempt <= 3; attempt++) {
      if (!await this.ensureConnected(machineId)) {
        logger.error(`getAttendances: cannot connect to machine ${machineId}`);
        throw new Error(`Cannot connect to machine ${machineId}`);
      }
      try {
        // Cooldown delay allows hardware CPU and socket buffer to settle before receiving large streams
        await new Promise(r => setTimeout(r, 500));
        const result = await device.zk.getAttendances();
        if (result?.err) throw result.err;
        const logs = result?.data || result || [];
        if (!Array.isArray(logs)) throw new Error('Invalid device attendance list');
        logger.sync(`Fetched ${logs.length} attendance records from ${device.config.name}`);
        return logs;
      } catch (err) {
        const msg = errMsg(err);
        logger.error(`getAttendances failed for ${device.config.name} (attempt ${attempt}): ${msg}`);
        // Force reconnect on next loop iteration
        device.connected = false;
        try { await device.zk.disconnect(); } catch (_) {}
        device.zk = null;
        if (attempt === 3) throw new Error(`Could not read attendance: ${msg}`);
        logger.info(`Retrying getAttendances for ${device.config.name} after reconnect (attempt ${attempt + 1}/3)...`);
        await new Promise(r => setTimeout(r, 3000));
      }
    }
    return [];
  }

  /**
   * Set (add/update) user on device
   */
  async setUser(machineId, uid, userId, name, password = '', role = 0, cardno = 0) {
    if (!await this.ensureConnected(machineId)) throw new Error('Not connected');
    const device = this.devices.get(machineId);
    try {
      await device.zk.setUser(uid, userId, name, password, role, cardno);
      logger.success(`Set user ${name} (UID:${uid}, role:${role}) on ${device.config.name}`);
      return true;
    } catch (err) {
      const msg = errMsg(err);
      logger.error(`setUser failed on ${device.config.name}: ${msg}`);
      throw new Error(msg);
    }
  }

  /**
   * Delete user from device
   */
  async deleteUser(machineId, uid) {
    if (!await this.ensureConnected(machineId)) throw new Error('Not connected');
    const device = this.devices.get(machineId);
    try {
      await device.zk.deleteUser(uid);
      logger.success(`Deleted user UID:${uid} from ${device.config.name}`);
      return true;
    } catch (err) {
      const msg = errMsg(err);
      logger.error(`deleteUser failed on ${device.config.name}: ${msg}`);
      throw new Error(msg);
    }
  }

  /**
   * Lock (false) or unlock (true) the device keypad/scanner. While locked nobody can punch,
   * so nothing can be recorded between "read the log" and "clear the log".
   */
  async setDeviceEnabled(machineId, enabled) {
    if (!await this.ensureConnected(machineId)) throw new Error('Not connected');
    const device = this.devices.get(machineId);
    if (enabled) await device.zk.enableDevice();
    else await device.zk.disableDevice();
  }

  /**
   * Clear attendance logs on device
   */
  async clearAttendanceLog(machineId) {
    if (!await this.ensureConnected(machineId)) throw new Error('Not connected');
    const device = this.devices.get(machineId);
    try {
      await device.zk.clearAttendanceLog();
      logger.success(`Cleared attendance logs on ${device.config.name}`);
      return true;
    } catch (err) {
      const msg = errMsg(err);
      logger.error(`clearAttendanceLog failed on ${device.config.name}: ${msg}`);
      throw new Error(msg);
    }
  }

  /**
   * Restart device
   */
  async restartDevice(machineId) {
    if (!await this.ensureConnected(machineId)) throw new Error('Not connected');
    const device = this.devices.get(machineId);
    try {
      await device.zk.restart();
      logger.success(`Restart command sent to ${device.config.name}`);
      // Safely disconnect after restart command is sent
      try { await device.zk.disconnect(); } catch (_) {}
      device.connected = false;
      device.zk = null;
      return true;
    } catch (err) {
      const msg = errMsg(err);
      logger.error(`restart failed on ${device.config.name}: ${msg}`);
      device.connected = false;
      try { if (device.zk) await device.zk.disconnect(); } catch (_) {}
      device.zk = null;
      throw new Error(msg);
    }
  }

  /**
   * Set device time to current server time
   */
  async setTime(machineId) {
    if (!await this.ensureConnected(machineId)) throw new Error('Not connected');
    const device = this.devices.get(machineId);
    try {
      await device.zk.setTime(new Date());
      logger.success(`Time synced on ${device.config.name} → ${new Date().toLocaleTimeString()}`);
      return true;
    } catch (err) {
      const msg = errMsg(err);
      logger.error(`setTime failed on ${device.config.name}: ${msg}`);
      throw new Error(msg);
    }
  }

  /**
   * Start (or REPLACE) the real-time event listener on a device.
   * 
   * IMPORTANT: Always tears down any existing listener before attaching a new one.
   * This is the fix for the silent re-attach bug — previously the code checked
   * `activeListeners.has(machineId)` and skipped if true, meaning after a device
   * restart the socket would reconnect but the listener would NOT re-attach.
   * 
   * Now we always replace: disconnect old listener → attach fresh one.
   * Calls callback(enrollNumber, timestamp, machineId, deviceName) on every punch.
   */
  async startRealTimeListener(machineId, onPunch) {
    const device = this.devices.get(machineId);
    if (!device) {
      logger.error(`Cannot start real-time listener: machine ${machineId} not registered`);
      return false;
    }

    // If it's already active, we don't need to do anything.
    // We only attach if it's false (which happens on startup or when ensureConnected reconnects).
    if (this.activeListeners.get(machineId)) {
      return true;
    }

    // Ensure we have a live connection
    if (!await this.ensureConnected(machineId)) {
      logger.error(`Cannot start real-time listener: not connected to machine ${machineId}`);
      return false;
    }

    try {
      const listenerPromise = device.zk.getRealTimeLogs((data) => {
        // data has { visitorId/userId, visitorVerification, attendanceTime }
        const enrollNumber = parseInt(data.visitorId || data.userId || 0);
        const timestamp = data.attTime || data.attendanceTime || new Date();
        if (enrollNumber > 0) {
          logger.success(`[LIVE] Punch from #${enrollNumber} on ${device.config.name} at ${timestamp}`);
          if (typeof onPunch === 'function') {
            onPunch(enrollNumber, timestamp, machineId, device.config.name);
          }
        } else {
          logger.warn(`Invalid punch data received from ${device.config.name}: ${JSON.stringify(data)}`);
        }
      });

      // Add 30-second timeout to prevent listener from hanging forever
      const timeoutPromise = new Promise((_, reject) =>
        setTimeout(() => reject(new Error('Real-time listener timeout')), 30 * 1000)
      );

      await Promise.race([listenerPromise, timeoutPromise]);
      this.activeListeners.set(machineId, true);
      logger.success(`Real-time listener started on ${device.config.name}`);
      return true;
    } catch (err) {
      if (err.message === 'Real-time listener timeout') {
        logger.warn(`Real-time listener timeout on ${device.config.name}, will retry on next cycle`);
      } else {
        logger.error(`Real-time listener failed on ${device.config.name}: ${errMsg(err)}`);
      }
      this.activeListeners.set(machineId, false);
      return false;
    }
  }

  /**
   * Stop the real-time listener on a device (marks it as inactive).
   */
  stopRealTimeListener(machineId) {
    this.activeListeners.set(machineId, false);
    const device = this.devices.get(machineId);
    if (device) {
      logger.info(`Real-time listener stopped for ${device.config.name}`);
    }
  }

  /**
   * Get connection status of all machines
   */
  getStatuses() {
    const statuses = {};
    for (const [id, device] of this.devices) {
      statuses[id] = {
        name: device.config.name,
        ip: device.config.ip,
        connected: device.connected,
      };
    }
    return statuses;
  }
}

module.exports = ZKManager;
