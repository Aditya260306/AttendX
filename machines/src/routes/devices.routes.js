const express = require('express');
const router = express.Router();
const multer = require('multer');
const upload = multer({ storage: multer.memoryStorage() });
const devicesController = require('../controllers/devices.controller');
const { downloadAttlog } = require('../controllers/download-attlog.controller');

// Device CRUD
router.get('/', devicesController.getAllDevices);
router.get('/:id', devicesController.getDeviceById);
router.post('/', devicesController.createDevice);
router.put('/:id', devicesController.updateDevice);
router.delete('/:id', devicesController.deleteDevice);

// Backup Upload & Preview Routes
router.post('/preview-backup', upload.single('file'), devicesController.previewBackupFile);
router.post('/upload-backup', upload.single('file'), devicesController.uploadBackupFile);

// Device Operations
router.get('/:id/users', devicesController.getDeviceUsers);
router.get('/:id/status', devicesController.getDeviceStatus);
router.post('/:id/commands', devicesController.queueCommand);
router.get('/:id/commands', devicesController.getDeviceCommands);

// Direct attlog download over LAN
router.get('/:id/download-attlog', downloadAttlog);

module.exports = router;

