const { getRequestUserId } = require('../middleware/auth.middleware');
const { engine } = require('../services/engine-instance');

async function listRules(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const rules = await engine.knowledge.listRules(userId);
    res.json({ success: true, data: rules });
  } catch (err) {
    next(err);
  }
}

async function createRule(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const rule = await engine.knowledge.createRule({
      userId,
      ...req.body,
      expiresAt: req.body.expiresAt ? new Date(req.body.expiresAt) : null,
    });
    res.status(201).json({ success: true, data: rule });
  } catch (err) {
    next(err);
  }
}

async function updateRule(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const rule = await engine.knowledge.updateRule({
      userId,
      ruleId: String(req.params.id),
      patch: {
        ...req.body,
        expiresAt:
          req.body.expiresAt === undefined
            ? undefined
            : req.body.expiresAt === null
              ? null
              : new Date(req.body.expiresAt),
      },
    });
    res.json({ success: true, data: rule });
  } catch (err) {
    next(err);
  }
}

async function disableRule(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const rule = await engine.knowledge.disableRule(
      userId,
      String(req.params.id),
      req.body?.reason,
    );
    res.json({ success: true, data: rule });
  } catch (err) {
    next(err);
  }
}

async function enableRule(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const rule = await engine.knowledge.enableRule(
      userId,
      String(req.params.id),
      req.body?.reason,
    );
    res.json({ success: true, data: rule });
  } catch (err) {
    next(err);
  }
}

async function getRuleVersions(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const versions = await engine.knowledge.getRuleVersions(userId, String(req.params.id));
    res.json({ success: true, data: versions });
  } catch (err) {
    next(err);
  }
}

async function listConflicts(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const reviewTxns = await engine.searchTransactions(userId, { status: 'NEEDS_REVIEW' });
    const conflicts = [];
    for (const txn of reviewTxns) {
      const evs = await engine.decisions.getEvidenceForTransaction(
        userId,
        txn.id,
        'CATEGORY_CLASSIFICATION',
      );
      const latest = evs.length > 0 ? evs[evs.length - 1] : null;
      if (latest) {
        conflicts.push({ transaction: txn, evidence: latest });
      }
    }
    res.json({ success: true, data: conflicts });
  } catch (err) {
    next(err);
  }
}

async function reclassifyHistorical(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const result = await engine.knowledge.reclassifyHistorical({
      userId,
      ruleId: String(req.params.id),
      includeConfirmed: Boolean(req.body?.includeConfirmed),
    });
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

async function submitFeedback(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const fb = await engine.knowledge.submitFeedback({ userId, ...req.body });
    res.status(201).json({ success: true, data: fb });
  } catch (err) {
    next(err);
  }
}

async function listFeedback(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const feedback = await engine.knowledge.listFeedback(userId);
    res.json({ success: true, data: feedback });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  listRules,
  createRule,
  updateRule,
  disableRule,
  enableRule,
  getRuleVersions,
  listConflicts,
  reclassifyHistorical,
  submitFeedback,
  listFeedback,
};
