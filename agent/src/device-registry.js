const { createClient } = require('@supabase/supabase-js');
const ZKManager = require('./zk-manager');
const config = require('./config');

class DeviceRegistry {
  constructor() {
    this.devices = new Map(); // Map<deviceId, ZKManager>
    this.supabase = createClient(config.supabase.url, config.supabase.key);
    this.initialized = false;
  }

  /**
   * Initialize registry by loading devices from Supabase
   */
  async initialize() {
    try {
      console.log('[DEVICE_REGISTRY] Initializing device registry...');
      await this.loadDevicesFromSupabase();
      this.setupRealtimeSubscription();
      this.startHealthCheck();
      this.initialized = true;
      console.log(`[DEVICE_REGISTRY] Registry initialized with ${this.devices.size} device(s)`);
    } catch (error) {
      console.error('[DEVICE_REGISTRY] Initialization error:', error.message);
      throw error;
    }
  }

  /**
   * Load all active devices from Supabase
   */
  async loadDevicesFromSupabase() {
    try {
      const { data, error } = await this.supabase
        .from('devices')
        .select('*')
        .eq('is_active', true);

      if (error) throw error;

      // Clear existing devices
      for (const [, zkManager] of this.devices) {
        await zkManager.disconnect();
      }
      this.devices.clear();

      // Add new devices
      for (const device of data || []) {
        const zkManager = new ZKManager(device.id, device.ip_address, device.port);
        this.devices.set(device.id, zkManager);
        console.log(`[DEVICE_REGISTRY] Registered device: ${device.name} (${device.ip_address}:${device.port})`);
      }
    } catch (error) {
      console.error('[DEVICE_REGISTRY] Error loading devices:', error.message);
      throw error;
    }
  }

  /**
   * Setup realtime subscription to device changes
   */
  setupRealtimeSubscription() {
    this.supabase
      .channel('devices_changes')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'devices' },
        (payload) => this.handleDeviceChange(payload)
      )
      .subscribe();

    console.log('[DEVICE_REGISTRY] Realtime subscription setup complete');
  }

  /**
   * Handle device changes (insert, update, delete)
   */
  async handleDeviceChange(payload) {
    console.log('[DEVICE_REGISTRY] Device change detected:', payload.eventType);

    if (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') {
      const device = payload.new;
      if (device.is_active && !this.devices.has(device.id)) {
        const zkManager = new ZKManager(device.id, device.ip_address, device.port);
        this.devices.set(device.id, zkManager);
        console.log(`[DEVICE_REGISTRY] Added device: ${device.name}`);
      } else if (!device.is_active && this.devices.has(device.id)) {
        await this.removeDevice(device.id);
      }
    } else if (payload.eventType === 'DELETE') {
      await this.removeDevice(payload.old.id);
    }
  }

  /**
   * Remove device from registry
   */
  async removeDevice(deviceId) {
    const zkManager = this.devices.get(deviceId);
    if (zkManager) {
      await zkManager.disconnect();
      this.devices.delete(deviceId);
      console.log(`[DEVICE_REGISTRY] Removed device: ${deviceId}`);
    }
  }

  /**
   * Get device by ID
   */
  getDevice(deviceId) {
    return this.devices.get(deviceId);
  }

  /**
   * Get device by IP address
   */
  async getDeviceByIp(ipAddress) {
    for (const [, zkManager] of this.devices) {
      if (zkManager.ip === ipAddress) return zkManager;
    }
    return null;
  }

  /**
   * Get all devices
   */
  getAllDevices() {
    return Array.from(this.devices.values());
  }

  /**
   * Get device status
   */
  getDeviceStatus(deviceId) {
    const zkManager = this.devices.get(deviceId);
    if (!zkManager) return null;
    return zkManager.getStatus();
  }

  /**
   * Get all devices status
   */
  getAllDevicesStatus() {
    const status = {};
    for (const [deviceId, zkManager] of this.devices) {
      status[deviceId] = zkManager.getStatus();
    }
    return status;
  }

  /**
   * Start periodic health checks
   */
  startHealthCheck() {
    setInterval(async () => {
      console.log('[DEVICE_REGISTRY] Running health check...');
      for (const [deviceId, zkManager] of this.devices) {
        const isHealthy = await zkManager.checkHealth();
        if (!isHealthy) {
          console.warn(`[DEVICE_REGISTRY] Device ${deviceId} health check failed`);
          // Try to reconnect
          await zkManager.connect();
        }
      }
    }, config.devices.keepAliveInterval);
  }

  /**
   * Shutdown all devices
   */
  async shutdown() {
    console.log('[DEVICE_REGISTRY] Shutting down all devices...');
    for (const [, zkManager] of this.devices) {
      await zkManager.disconnect();
    }
    this.devices.clear();
  }
}

module.exports = new DeviceRegistry();
