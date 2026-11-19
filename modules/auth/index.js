// PUBLIC API of the auth module.
import path from 'node:path';
import { createAccessTokens } from './tokens.js';
import { createRequireAuth } from './auth.middleware.js';
import { createAuthService } from './auth.service.js';
import { createAuthRouter } from './auth.routes.js';

export const authMigrations = { module: 'auth', dir: path.join(import.meta.dirname, 'migrations') };

const CLEANUP_INTERVAL_MS = 60 * 60 * 1000;

// requireAuth only needs the token keys, so it's created first and handed to every module.
export function createRequireAuthMiddleware(config) {
  return createRequireAuth(createAccessTokens(config));
}

export function createAuthModule({ db, config, logger, eventBus, userApi }) {
  const authService = createAuthService({
    db,
    config,
    logger,
    accessTokens: createAccessTokens(config),
    userApi,
  });

  // A deleted account must not be able to mint new access tokens.
  // eventBus?.subscribe('user.deleted', ({ userId }, { tx }) => authService.revokeAllForUser(tx, userId));

  let cleanupTimer;
  return {
    router: createAuthRouter({ authService, config }),

    start() {
      cleanupTimer = setInterval(() => {
        authService
          .deleteExpiredTokens()
          .then((count) => count && logger.info({ count }, 'expired refresh tokens deleted'))
          .catch((err) => logger.error({ err }, 'refresh token cleanup failed'));
      }, CLEANUP_INTERVAL_MS).unref();
    },

    stop() {
      clearInterval(cleanupTimer);
    },
  };
}
