const express = require('express');
const prefCtrl = require('../controllers/preference.controller');
const { validateBody } = require('../middleware/validate.middleware');
const { onboardingSchema, setPreferenceSchema } = require('../utils/validators');

const router = express.Router();

router.get('/preferences', prefCtrl.listPreferences);
router.put('/preferences/:key', validateBody(setPreferenceSchema), prefCtrl.upsertPreference);
router.get('/onboarding', prefCtrl.getOnboarding);
router.post('/onboarding', validateBody(onboardingSchema), prefCtrl.completeOnboarding);

module.exports = router;
