import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { jwtVerify, SignJWT } from 'jose';

// Short-lived JWT access tokens: verified without a DB lookup on every request.
export function createAccessTokens(config) {
  const key = new TextEncoder().encode(config.JWT_SECRET);
  const options = { issuer: config.JWT_ISSUER, audience: config.JWT_AUDIENCE, algorithms: ['HS256'] };

  return {
    ttlSeconds: config.ACCESS_TOKEN_TTL_SECONDS,

    sign(userId) {
      return new SignJWT({})
        .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
        .setSubject(userId)
        .setIssuer(config.JWT_ISSUER)
        .setAudience(config.JWT_AUDIENCE)
        .setIssuedAt()
        .setJti(randomUUID())
        .setExpirationTime(`${config.ACCESS_TOKEN_TTL_SECONDS}s`)
        .sign(key);
    },

    // Returns the user id, or null when the token is invalid/expired.
    async verify(token) {
      try {
        const { payload } = await jwtVerify(token, key, options);
        return typeof payload.sub === 'string' ? payload.sub : null;
      } catch {
        return null;
      }
    },
  };
}

// Long-lived opaque refresh tokens: random, stored hashed, rotated on every use.
export function newRefreshToken() {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: hashRefreshToken(token) };
}

export const hashRefreshToken = (token) => createHash('sha256').update(token).digest('hex');
