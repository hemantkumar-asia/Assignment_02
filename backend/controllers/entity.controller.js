const { getRequestUserId } = require('../middleware/auth.middleware');
const { engine } = require('../services/engine-instance');

async function searchEntities(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const entities = await engine.entities.listEntities(userId, {
      entityType: typeof req.query.entityType === 'string' ? req.query.entityType : undefined,
      query: typeof req.query.q === 'string' ? req.query.q : undefined,
    });
    res.json({ success: true, data: entities });
  } catch (err) {
    next(err);
  }
}

async function createEntity(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const entity = await engine.entities.createEntity({ userId, ...req.body });
    res.status(201).json({ success: true, data: entity });
  } catch (err) {
    next(err);
  }
}

async function getEntityById(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const entity = await engine.entities.getEntityById(userId, String(req.params.id));
    res.json({ success: true, data: entity });
  } catch (err) {
    next(err);
  }
}

async function listAliases(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const aliases = await engine.entities.listAliases(userId, String(req.params.id));
    res.json({ success: true, data: aliases });
  } catch (err) {
    next(err);
  }
}

async function addAlias(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const alias = await engine.entities.addAlias({
      userId,
      entityId: String(req.params.id),
      aliasRaw: req.body.aliasRaw,
      matchType: req.body.matchType,
    });
    res.status(201).json({ success: true, data: alias });
  } catch (err) {
    next(err);
  }
}

async function deleteAlias(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    await engine.entities.deleteAlias(userId, String(req.params.id), String(req.params.aliasId));
    res.json({ success: true, data: { deleted: true } });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  searchEntities,
  createEntity,
  getEntityById,
  listAliases,
  addAlias,
  deleteAlias,
};
