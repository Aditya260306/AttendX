const { createClient } = require('@supabase/supabase-js');
const deviceRegistry = require('./device-registry');
const config = require('./config');

class CommandExecutor {
  constructor() {
    this.supabase = createClient(config.supabase.url, config.supabase.key);
  }

  /**
   * Execute command on device
   */
  async executeCommand(commandId, deviceId, command, payload) {
    try {
      console.log(`[COMMAND_EXECUTOR] Executing command ${commandId}: ${command} on device ${deviceId}`);

      // Get device
      const zkManager = deviceRegistry.getDevice(deviceId);
      if (!zkManager) {
        throw new Error(`Device ${deviceId} not found`);
      }

      // Mark as processing
      await this.updateCommandStatus(commandId, 'processing');

      // Execute command
      const result = await zkManager.sendCommand(command, payload);

      // Mark as completed
      await this.updateCommandStatus(commandId, 'completed', result);
      console.log(`[COMMAND_EXECUTOR] Command ${commandId} completed successfully`);

      return result;
    } catch (error) {
      console.error(`[COMMAND_EXECUTOR] Command ${commandId} failed:`, error.message);
      await this.updateCommandStatus(commandId, 'failed', { error: error.message });
      throw error;
    }
  }

  /**
   * Update command status in Supabase
   */
  async updateCommandStatus(commandId, status, result = null) {
    try {
      const updateData = {
        status,
        updated_at: new Date().toISOString()
      };

      if (result) {
        updateData.result = JSON.stringify(result);
      }

      const { error } = await this.supabase
        .from('device_commands')
        .update(updateData)
        .eq('id', commandId);

      if (error) throw error;
    } catch (error) {
      console.error(`[COMMAND_EXECUTOR] Error updating command status:`, error.message);
    }
  }

  /**
   * Process pending commands
   */
  async processPendingCommands() {
    try {
      const { data, error } = await this.supabase
        .from('device_commands')
        .select('*')
        .eq('status', 'pending')
        .order('created_at', { ascending: true })
        .limit(10);

      if (error) throw error;

      for (const cmd of data || []) {
        try {
          await this.executeCommand(
            cmd.id,
            cmd.device_id,
            cmd.command_type,
            cmd.payload ? JSON.parse(cmd.payload) : {}
          );
        } catch (cmdError) {
          console.error(`[COMMAND_EXECUTOR] Failed to execute command ${cmd.id}:`, cmdError.message);
        }
      }
    } catch (error) {
      console.error(`[COMMAND_EXECUTOR] Error processing pending commands:`, error.message);
    }
  }

  /**
   * Setup command polling
   */
  startCommandPoling(interval = 5000) {
    console.log(`[COMMAND_EXECUTOR] Starting command polling (${interval}ms)`);
    setInterval(() => this.processPendingCommands(), interval);
  }

  /**
   * Sync users to device
   */
  async syncUsersToDevice(deviceId, employees) {
    try {
      console.log(`[COMMAND_EXECUTOR] Syncing ${employees.length} users to device ${deviceId}`);

      const zkManager = deviceRegistry.getDevice(deviceId);
      if (!zkManager) {
        throw new Error(`Device ${deviceId} not found`);
      }

      // First, get existing users on device
      let existingUsers = [];
      try {
        const result = await zkManager.sendCommand('get_users');
        existingUsers = result.data || [];
      } catch (error) {
        console.warn(`[COMMAND_EXECUTOR] Could not fetch existing users from device:`, error.message);
      }

      const existingUserIds = new Set(existingUsers.map(u => u.userId));
      const syncResults = {
        added: 0,
        updated: 0,
        failed: 0,
        errors: []
      };

      // Add/update employees
      for (const emp of employees) {
        try {
          await zkManager.sendCommand('add_user', {
            userId: emp.id,
            name: emp.name,
            password: emp.id.toString()
          });

          if (existingUserIds.has(emp.id)) {
            syncResults.updated++;
          } else {
            syncResults.added++;
          }
        } catch (error) {
          syncResults.failed++;
          syncResults.errors.push({ userId: emp.id, error: error.message });
          console.error(`[COMMAND_EXECUTOR] Failed to sync user ${emp.id}:`, error.message);
        }
      }

      console.log(`[COMMAND_EXECUTOR] Sync complete: ${syncResults.added} added, ${syncResults.updated} updated, ${syncResults.failed} failed`);
      return syncResults;
    } catch (error) {
      console.error(`[COMMAND_EXECUTOR] Sync users error:`, error.message);
      throw error;
    }
  }

  /**
   * Get attendance data from device
   */
  async getAttendanceData(deviceId) {
    try {
      console.log(`[COMMAND_EXECUTOR] Fetching attendance data from device ${deviceId}`);

      const zkManager = deviceRegistry.getDevice(deviceId);
      if (!zkManager) {
        throw new Error(`Device ${deviceId} not found`);
      }

      const result = await zkManager.sendCommand('get_attendance');
      console.log(`[COMMAND_EXECUTOR] Retrieved ${result.data?.length || 0} attendance records`);
      return result.data || [];
    } catch (error) {
      console.error(`[COMMAND_EXECUTOR] Error fetching attendance:`, error.message);
      throw error;
    }
  }
}

module.exports = new CommandExecutor();
