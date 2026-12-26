import { Router } from 'express';
import { createAuthController } from '../controllers/auth.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { validate } from '../middleware/validation.middleware.js';
import { authRateLimiter } from '../middleware/rateLimit.middleware.js';
import { authSchemas } from '../validators/auth.validator.js';

export function createAuthRouter(config) {
  const router = Router();
  const controller = createAuthController(config);
  const limit = authRateLimiter(config);
  router.post('/register', limit, validate({ body: authSchemas.register }), controller.register);
  router.post('/login', limit, validate({ body: authSchemas.login }), controller.login);
  // no credential limit here: it needs a valid signed cookie and runs on every page load (the global limit applies)
  router.post('/refresh', controller.refresh);
  router.post('/logout', controller.logout);
  router.get('/me', authenticate(config), controller.me);
  return router;
}
