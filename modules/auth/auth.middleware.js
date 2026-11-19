import { unauthorized } from './shared/errors.js';

// Other modules use this to protect their routes.
// It puts req.userId on the request so they know WHO is calling.
export function createRequireAuth(accessTokens) {
  return async function requireAuth(req, res, next) {
    const [scheme, token] = req.headers.authorization?.split(' ') ?? [];
    const userId = scheme === 'Bearer' && token ? await accessTokens.verify(token) : null;
    if (!userId) throw unauthorized();
    req.userId = userId;
    next();
  };
}
