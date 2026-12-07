const express = require('express');
const { requireAuth } = require('../middleware/auth.middleware');
const { publicAuthRouter, protectedAuthRouter } = require('./auth.routes');
const preferenceRouter = require('./preference.routes');
const accountRouter = require('./account.routes');
const importRouter = require('./import.routes');
const transactionRouter = require('./transaction.routes');
const entityDuplicateRouter = require('./entityDuplicate.routes');
const categoryRouter = require('./category.routes');
const ruleReconciliationRouter = require('./ruleReconciliation.routes');

const apiRouter = express.Router();

// Public authentication endpoints
apiRouter.use(publicAuthRouter);

// Authenticate all remaining /api/* routes via Bearer JWT
apiRouter.use(requireAuth);

apiRouter.use(protectedAuthRouter);
apiRouter.use(preferenceRouter);
apiRouter.use(accountRouter);
apiRouter.use(importRouter);
apiRouter.use(transactionRouter);
apiRouter.use(entityDuplicateRouter);
apiRouter.use(categoryRouter);
apiRouter.use(ruleReconciliationRouter);

module.exports = apiRouter;
