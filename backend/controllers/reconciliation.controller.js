const { getRequestUserId } = require('../middleware/auth.middleware');
const { engine } = require('../services/engine-instance');

async function listRelationships(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const statusFilter = typeof req.query.status === 'string' ? req.query.status : undefined;
    const rels = await engine.reconciliation.listRelationships(userId, statusFilter);
    res.json({ success: true, data: rels });
  } catch (err) {
    next(err);
  }
}

async function confirmRelationship(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const rel = await engine.reconciliation.resolveRelationship({
      userId,
      relationshipId: String(req.params.id),
      action: 'CONFIRM',
      notes: req.body?.notes,
    });
    res.json({ success: true, data: rel });
  } catch (err) {
    next(err);
  }
}

async function rejectRelationship(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const rel = await engine.reconciliation.resolveRelationship({
      userId,
      relationshipId: String(req.params.id),
      action: 'REJECT',
      notes: req.body?.notes,
    });
    res.json({ success: true, data: rel });
  } catch (err) {
    next(err);
  }
}

async function splitRelationship(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const rel = await engine.reconciliation.createSplitOrPartialLink({
      userId,
      ...req.body,
    });
    res.status(201).json({ success: true, data: rel });
  } catch (err) {
    next(err);
  }
}

async function runReconciliation(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const result = await engine.reconciliation.runControlledReconciliation(userId);
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

async function getNetSpendSummary(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const summary = await engine.reconciliation.computeNetSpendByCurrency(userId);
    res.json({ success: true, data: summary });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  listRelationships,
  confirmRelationship,
  rejectRelationship,
  splitRelationship,
  runReconciliation,
  getNetSpendSummary,
};
