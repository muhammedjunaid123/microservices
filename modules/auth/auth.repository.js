import { randomUUID } from 'node:crypto';

// Private to the auth module.
export const authRepository = {
  async insertRefreshToken(db, { userId, familyId, hash, expiresAt }) {
    
    await db.query(
      `INSERT INTO auth_refresh_tokens (id, user_id, family_id, token_hash, expires_at)
       VALUES (?, ?, ?, ?, ?)`,
      [randomUUID(), userId, familyId, hash, expiresAt],
    );
  },

  // Row-locks the token so two concurrent refreshes with the same token can't both succeed.
  async findByHashForUpdate(db, hash) {
    const { rows } = await db.query(
      `SELECT id, user_id AS userId, family_id AS familyId, expires_at AS expiresAt, revoked_at AS revokedAt
       FROM auth_refresh_tokens WHERE token_hash = ? FOR UPDATE`,
      [hash],
    );
    return rows[0] ?? null;
  },

  async revoke(db, id) {
    await db.query('UPDATE auth_refresh_tokens SET revoked_at = NOW(6) WHERE id = ?', [id]);
  },

  async revokeFamily(db, familyId) {
    await db.query(
      'UPDATE auth_refresh_tokens SET revoked_at = NOW(6) WHERE family_id = ? AND revoked_at IS NULL',
      [familyId],
    );
  },

  // MySQL can't UPDATE a table while selecting from it in a subquery, so join it to itself.
  async revokeFamilyByHash(db, hash) {
    await db.query(
      `UPDATE auth_refresh_tokens AS t
       JOIN auth_refresh_tokens AS spent ON spent.family_id = t.family_id
       SET t.revoked_at = NOW(6)
       WHERE spent.token_hash = ? AND t.revoked_at IS NULL`,
      [hash],
    );
  },

  async deleteAllForUser(db, userId) {
    await db.query('DELETE FROM auth_refresh_tokens WHERE user_id = ?', [userId]);
  },

  async deleteExpired(db) {
    const { rowCount } = await db.query('DELETE FROM auth_refresh_tokens WHERE expires_at < NOW(6) - INTERVAL 1 DAY');
    return rowCount;
  },
};
