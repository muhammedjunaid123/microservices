// AUTH MODULE — business logic.
// Owns the `auth_refresh_tokens` table. Talks to the user module ONLY through `userApi`
// (its public API), never through user.repository.js or the users table.
//
// Two kinds of tokens:
//   - access token  : short-lived JWT (15 min). Sent as "Authorization: Bearer ...".
//                     Verified by signature only, no DB lookup (see auth.middleware.js).
//   - refresh token : long-lived random string (30 days). Only its SHA-256 hash is stored.
//                     Exchanged at /auth/refresh for a NEW pair; each one works exactly once.
import { randomUUID } from "node:crypto";
import { authRepository } from "./auth.repository.js";
import { hashRefreshToken, newRefreshToken } from "./tokens.js";
import { withTransaction } from "./shared/db.js";
import { unauthorized } from "./shared/errors.js";
import { response } from "express";
import { error } from "node:console";
import { grpcCall } from "./shared/grpc.util.js";

const DAY_MS = 24 * 60 * 60 * 1000;

export function createAuthService({
  db,
  config,
  logger,
  accessTokens,
  userApi,
}) {
  // Stores a new refresh token and returns the token pair for the client.
  // `familyId` groups every token that descends from one login, so the whole
  // login session can be revoked at once (logout, or theft detected).
  async function issueTokens(tx, userId, familyId = randomUUID()) {
    const refresh = newRefreshToken();

    await authRepository.insertRefreshToken(tx, {
      userId,
      familyId,
      hash: refresh.hash,
      expiresAt: new Date(Date.now() + config.REFRESH_TOKEN_TTL_DAYS * DAY_MS),
    });
    return {
      accessToken: await accessTokens.sign(userId),
      refreshToken: refresh.token,
      tokenType: "Bearer",
      expiresIn: accessTokens.ttlSeconds,
    };
  }

  return {
    // REGISTER: user module creates the user, and in the same transaction we store the
    // first refresh token. If either step fails, both are rolled back.
    async register({ name, email, password }) {
      const { user, extra: tokens } = await userApi.createUser(
        { name, email, password },
        { afterCreate: (tx, created) => issueTokens(tx, created.id) },
        (error, response) => {
          if (error) {
            logger.error({ error }, "gRPC request failed");
            return;
          }
        },
      );
      return { user, ...tokens };
    },

    // LOGIN: user module checks the password; we issue a fresh token pair (a new family).
    async login({ email, password }) {
      const user = await grpcCall(userApi.verifyCredentials.bind(userApi), {
        email,
        password,
      });

      // Same message for "unknown email" and "wrong password" to prevent account enumeration.
      if (!user) throw unauthorized("Invalid email or password");
      return { user, ...(await issueTokens(db, user.id)) };
    },

    // REFRESH (rotation with reuse detection). FLOW:
    //   1. find the token by hash and LOCK its row (FOR UPDATE), so two parallel refreshes
    //      with the same token can't both succeed
    //   2. unknown or expired           → 401
    //   3. already used (revoked)       → someone replayed an old token: probably stolen.
    //                                     Revoke the whole family (logs out thief AND user).
    //   4. valid                        → mark it used and issue a new pair in the same family
    async refresh(refreshToken) {
      const hash = hashRefreshToken(refreshToken);
      const result = await withTransaction(db, async (tx) => {
        const row = await authRepository.findByHashForUpdate(tx, hash);
        if (!row || row.expiresAt < new Date()) return null;
        if (row.revokedAt) return { reused: row };
        await authRepository.revoke(tx, row.id);
        return { tokens: await issueTokens(tx, row.userId, row.familyId) };
      });

      if (result?.reused) {
        // Done after the transaction above has released its row lock.
        await authRepository.revokeFamily(db, result.reused.familyId);
        logger.warn(
          { userId: result.reused.userId },
          "refresh token reuse detected; session revoked",
        );
      }
      if (!result?.tokens) throw unauthorized("Invalid refresh token");
      return result.tokens;
    },

    // LOGOUT: revoke every token of this login session. Always succeeds (no info leak).
    // Access tokens already handed out stay valid until they expire (max 15 min).
    async logout(refreshToken) {
      await authRepository.revokeFamilyByHash(
        db,
        hashRefreshToken(refreshToken),
      );
    },

    // Called on `user.deleted`, inside the user module's transaction.
    revokeAllForUser: (tx, userId) =>
      authRepository.deleteAllForUser(tx, userId),

    // Housekeeping, run hourly by index.js.
    deleteExpiredTokens: () => authRepository.deleteExpired(db),
  };
}
