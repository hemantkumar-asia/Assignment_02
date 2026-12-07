const { randomUUID } = require('node:crypto');
const { getRequestUserId } = require('../middleware/auth.middleware');
const { engine } = require('../services/engine-instance');
const { ForbiddenError, ValidationError } = require('../utils/errors');

async function getCategoryTree(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const tree = await engine.categorization.getCategoryTree(userId);
    res.json({ success: true, data: tree });
  } catch (err) {
    next(err);
  }
}

async function createCategory(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const cat = await engine.categorization.createCustomCategory({ userId, ...req.body });
    res.status(201).json({ success: true, data: cat });
  } catch (err) {
    next(err);
  }
}

async function updateCategory(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const cat = await engine.categorization.updateCustomCategory({
      userId,
      categoryId: String(req.params.id),
      ...req.body,
    });
    res.json({ success: true, data: cat });
  } catch (err) {
    next(err);
  }
}

async function getCatalogue(_req, res, next) {
  try {
    const summary = await engine.categoryIntelligence.getKnowledgeCatalogueSummary();
    res.json({ success: true, data: summary });
  } catch (err) {
    next(err);
  }
}

async function predictCategory(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    let targetTxn;
    if (req.body.canonicalTransactionId) {
      targetTxn = await engine.getTransaction(userId, req.body.canonicalTransactionId);
    } else if (req.body.description) {
      const now = new Date();
      const desc = String(req.body.description).trim();
      targetTxn = {
        id: randomUUID(),
        userId,
        accountId: req.body.accountId || 'dry-run',
        primarySourceTransactionId: null,
        amount: req.body.amount || '100.0000',
        currency: 'INR',
        direction: req.body.direction || 'DEBIT',
        transactionDate: now,
        postedDate: now,
        originalDescription: desc,
        normalizedDescription: desc.toUpperCase(),
        paymentReference: null,
        paymentMethod: 'UNKNOWN',
        entityId: req.body.entityId || null,
        eventType: 'EXPENSE',
        categoryId: null,
        lifecycleStatus: 'POSTED',
        lifecycleUpdatedAt: now,
        status: 'UNKNOWN',
        isUserConfirmed: false,
        isExcludedFromSpend: false,
        createdAt: now,
        updatedAt: now,
      };
    } else {
      throw new ValidationError('Provide canonicalTransactionId or description');
    }

    const prediction = await engine.categoryIntelligence.predictCategory({
      userId,
      canonicalTransaction: targetTxn,
      persistEvidence: false,
    });
    res.json({ success: true, data: prediction });
  } catch (err) {
    next(err);
  }
}

async function getCollectiveConsent(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const summary = await engine.collectiveIntelligence.getUserContributionSummary(userId);
    res.json({ success: true, data: summary });
  } catch (err) {
    next(err);
  }
}

async function setCollectiveConsent(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const result = await engine.collectiveIntelligence.setConsent({
      userId,
      optedIn: req.body.optedIn,
      reason: req.body.reason,
    });
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

async function listCollectiveVersions(_req, res, next) {
  try {
    const [versions, active] = await Promise.all([
      engine.collectiveIntelligence.listPublicGraphVersions(),
      engine.collectiveIntelligence.getPublicActiveGraph(),
    ]);
    res.json({
      success: true,
      data: {
        activeVersionId: active ? active.version.id : null,
        activeVersionNumber: active ? active.version.versionNumber : null,
        versions,
      },
    });
  } catch (err) {
    next(err);
  }
}

async function getCollectiveVersionDetails(req, res, next) {
  try {
    const details = await engine.collectiveIntelligence.getPublicGraphVersionDetails(
      String(req.params.id),
    );
    res.json({ success: true, data: details });
  } catch (err) {
    next(err);
  }
}

function rejectOperatorMutation(_req, _res, next) {
  next(
    new ForbiddenError(
      'Collective graph lifecycle operations are restricted to trusted internal services and the operator CLI',
    ),
  );
}

module.exports = {
  getCategoryTree,
  createCategory,
  updateCategory,
  getCatalogue,
  predictCategory,
  getCollectiveConsent,
  setCollectiveConsent,
  listCollectiveVersions,
  getCollectiveVersionDetails,
  rejectOperatorMutation,
};
