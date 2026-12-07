const express = require('express');
const authCtrl = require('../controllers/auth.controller');
const { validateBody } = require('../middleware/validate.middleware');
const { createUserSchema, loginSchema } = require('../utils/validators');

const publicAuthRouter = express.Router();
publicAuthRouter.post('/auth/register', validateBody(createUserSchema), authCtrl.register);
publicAuthRouter.post('/users', validateBody(createUserSchema), authCtrl.register);
publicAuthRouter.post('/auth/login', validateBody(loginSchema), authCtrl.login);

const protectedAuthRouter = express.Router();
protectedAuthRouter.get('/users', authCtrl.listUsers);
protectedAuthRouter.get('/users/me', authCtrl.getMe);

module.exports = { publicAuthRouter, protectedAuthRouter };
