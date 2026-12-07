const express = require('express');
const dupCtrl = require('../controllers/duplicate.controller');
const entityCtrl = require('../controllers/entity.controller');
const { validateBody } = require('../middleware/validate.middleware');
const {
  createAliasSchema,
  createEntitySchema,
  resolveActionSchema,
} = require('../utils/validators');

const router = express.Router();

router.get('/duplicates', dupCtrl.listDuplicates);
router.post('/duplicates/:linkId/confirm', validateBody(resolveActionSchema), dupCtrl.confirmDuplicate);
router.post('/duplicates/:linkId/reject', validateBody(resolveActionSchema), dupCtrl.rejectDuplicate);

router.get('/entities/search', entityCtrl.searchEntities);
router.get('/entities', entityCtrl.searchEntities);
router.post('/entities', validateBody(createEntitySchema), entityCtrl.createEntity);
router.get('/entities/:id', entityCtrl.getEntityById);
router.get('/entities/:id/aliases', entityCtrl.listAliases);
router.post('/entities/:id/aliases', validateBody(createAliasSchema), entityCtrl.addAlias);
router.delete('/entities/:id/aliases/:aliasId', entityCtrl.deleteAlias);

module.exports = router;
