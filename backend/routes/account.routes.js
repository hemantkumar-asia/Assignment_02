const express = require('express');
const accCtrl = require('../controllers/account.controller');
const { validateBody } = require('../middleware/validate.middleware');
const { createAccountSchema, linkAccountsSchema } = require('../utils/validators');

const router = express.Router();

router.get('/accounts', accCtrl.listAccounts);
router.post('/accounts', validateBody(createAccountSchema), accCtrl.createAccount);
router.post('/accounts/relationships', validateBody(linkAccountsSchema), accCtrl.linkAccounts);
router.get('/accounts/:id', accCtrl.getAccountById);

module.exports = router;
