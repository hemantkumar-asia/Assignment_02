const { getRequestUserId } = require('../middleware/auth.middleware');
const { engine } = require('../services/engine-instance');

async function listDuplicates(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const pending = await engine.identification.listPendingDuplicates(userId);
    res.json({ success: true, data: pending });
  } catch (err) {
    next(err);
  }
}

async function confirmDuplicate(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const result = await engine.identification.resolveDuplicateLink({
      userId,
      linkId: String(req.params.linkId),
      action: 'CONFIRM',
      notes: req.body?.notes,
    });
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

async function rejectDuplicate(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const result = await engine.identification.resolveDuplicateLink({
      userId,
      linkId: String(req.params.linkId),
      action: 'REJECT',
      notes: req.body?.notes,
    });
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  listDuplicates,
  confirmDuplicate,
  rejectDuplicate,
};
