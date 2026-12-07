const express = require('express');
const catCtrl = require('../controllers/category.controller');
const { validateBody } = require('../middleware/validate.middleware');
const {
  collectiveConsentSchema,
  createCategorySchema,
  predictCategorySchema,
  updateCategorySchema,
} = require('../utils/validators');

const router = express.Router();

router.get('/categories/intelligence/catalogue', catCtrl.getCatalogue);
router.post(
  '/categories/intelligence/predict',
  validateBody(predictCategorySchema),
  catCtrl.predictCategory,
);

router.get('/categories/collective/consent', catCtrl.getCollectiveConsent);
router.put(
  '/categories/collective/consent',
  validateBody(collectiveConsentSchema),
  catCtrl.setCollectiveConsent,
);
router.get('/categories/collective/versions', catCtrl.listCollectiveVersions);
router.get('/categories/collective/versions/:id', catCtrl.getCollectiveVersionDetails);

router.post('/categories/collective/candidates', catCtrl.rejectOperatorMutation);
router.post('/categories/collective/versions/:id/validate', catCtrl.rejectOperatorMutation);
router.post('/categories/collective/versions/:id/publish', catCtrl.rejectOperatorMutation);
router.post('/categories/collective/rollback', catCtrl.rejectOperatorMutation);

router.get('/categories', catCtrl.getCategoryTree);
router.post('/categories', validateBody(createCategorySchema), catCtrl.createCategory);
router.patch('/categories/:id', validateBody(updateCategorySchema), catCtrl.updateCategory);

module.exports = router;
