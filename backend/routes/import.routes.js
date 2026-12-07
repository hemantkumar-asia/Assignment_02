const express = require('express');
const importCtrl = require('../controllers/import.controller');
const { upload } = require('../middleware/upload.middleware');

const router = express.Router();

router.post('/statements/preview', upload.single('file'), importCtrl.previewStatement);
router.post('/statements/upload', upload.single('file'), importCtrl.uploadStatement);
router.get('/documents', importCtrl.listDocuments);
router.get('/documents/:id/download', importCtrl.downloadDocument);
router.get('/jobs', importCtrl.listJobs);
router.get('/jobs/:jobId', importCtrl.getJobById);
router.post('/jobs/:jobId/retry', importCtrl.retryJob);

module.exports = router;
