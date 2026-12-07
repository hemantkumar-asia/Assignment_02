const express = require('express');
const ruleCtrl = require('../controllers/rule.controller');
const reconCtrl = require('../controllers/reconciliation.controller');
const { validateBody } = require('../middleware/validate.middleware');
const {
  createRuleSchema,
  resolveActionSchema,
  ruleStatusActionSchema,
  splitRelationshipSchema,
  submitFeedbackSchema,
  updateRuleSchema,
} = require('../utils/validators');

const router = express.Router();

router.get('/rules/conflicts', ruleCtrl.listConflicts);
router.get('/rules', ruleCtrl.listRules);
router.post('/rules', validateBody(createRuleSchema), ruleCtrl.createRule);
router.patch('/rules/:id', validateBody(updateRuleSchema), ruleCtrl.updateRule);
router.post('/rules/:id/disable', validateBody(ruleStatusActionSchema), ruleCtrl.disableRule);
router.post('/rules/:id/enable', validateBody(ruleStatusActionSchema), ruleCtrl.enableRule);
router.get('/rules/:id/versions', ruleCtrl.getRuleVersions);
router.post('/rules/:id/reclassify', ruleCtrl.reclassifyHistorical);

router.post('/feedback', validateBody(submitFeedbackSchema), ruleCtrl.submitFeedback);
router.get('/feedback', ruleCtrl.listFeedback);

router.get('/relationships', reconCtrl.listRelationships);
router.post('/relationships/split', validateBody(splitRelationshipSchema), reconCtrl.splitRelationship);
router.post('/relationships/:id/confirm', validateBody(resolveActionSchema), reconCtrl.confirmRelationship);
router.post('/relationships/:id/reject', validateBody(resolveActionSchema), reconCtrl.rejectRelationship);
router.post('/reconciliation/run', reconCtrl.runReconciliation);
router.get('/summary/net-spend', reconCtrl.getNetSpendSummary);

module.exports = router;
