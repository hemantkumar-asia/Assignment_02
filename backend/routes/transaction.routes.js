const express = require('express');
const txnCtrl = require('../controllers/transaction.controller');
const { validateBody } = require('../middleware/validate.middleware');
const {
  bulkCorrectClassificationSchema,
  confirmEntitySchema,
  correctClassificationSchema,
  lifecycleUpdateSchema,
  rejectEntitySchema,
  submitBatchSchema,
  submitTransactionSchema,
  updateTransactionDetailsSchema,
} = require('../utils/validators');

const router = express.Router();

// Static paths first before /:id parameter routes
router.post('/transactions/identify', validateBody(submitTransactionSchema), txnCtrl.identifyDryRun);
router.post('/transactions/batch/preview', validateBody(submitBatchSchema), txnCtrl.previewBatch);
router.post('/transactions/batch', validateBody(submitBatchSchema), txnCtrl.processBatch);
router.get('/transactions/export', txnCtrl.exportTransactions);
router.post(
  '/transactions/bulk-correct',
  validateBody(bulkCorrectClassificationSchema),
  txnCtrl.bulkCorrect,
);

router.get('/transactions', txnCtrl.searchTransactions);
router.post('/transactions', validateBody(submitTransactionSchema), txnCtrl.createTransaction);

router.get('/transactions/:id', txnCtrl.getTransaction);
router.patch(
  '/transactions/:id',
  validateBody(updateTransactionDetailsSchema),
  txnCtrl.updateTransaction,
);
router.get('/transactions/:id/details', txnCtrl.getTransactionDetails);
router.post(
  '/transactions/:id/lifecycle',
  validateBody(lifecycleUpdateSchema),
  txnCtrl.updateLifecycle,
);
router.post(
  '/transactions/:id/entity/confirm',
  validateBody(confirmEntitySchema),
  txnCtrl.confirmEntity,
);
router.post(
  '/transactions/:id/entity/reject',
  validateBody(rejectEntitySchema),
  txnCtrl.rejectEntity,
);
router.get('/transactions/:id/classifications', txnCtrl.getClassifications);
router.post(
  '/transactions/:id/correct',
  validateBody(correctClassificationSchema),
  txnCtrl.correctClassification,
);
router.get('/transactions/:id/evidence', txnCtrl.getEvidence);
router.get('/transactions/:id/relationships', txnCtrl.getRelationships);

module.exports = router;
