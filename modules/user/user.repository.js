import { randomUUID } from 'node:crypto';

// Private to the user module. Only user.service.js touches this table.
// Every function takes `db` (the pool or a transaction client) as its first argument.
const PUBLIC_COLUMNS = 'id, name, email, created_at AS createdAt';

export const userRepository = {
  async create(db, { name, email, passwordHash }) {
    const id = randomUUID();
    await db.query('INSERT INTO users (id, name, email, password_hash) VALUES (?, ?, ?, ?)', [
      id,
      name,
      email,
      passwordHash,
    ]);
    return this.findById(db, id);
  },

  async findByEmailWithHash(db, email) {
    const { rows } = await db.query(
      `SELECT ${PUBLIC_COLUMNS}, password_hash AS passwordHash FROM users WHERE email = ?`,
      [email],
    );
    return rows[0] ?? null;
  },

  async findById(db, id) {
    const { rows } = await db.query(`SELECT ${PUBLIC_COLUMNS} FROM users WHERE id = ?`, [id]);
    return rows[0] ?? null;
  },

  async findNamesByIds(db, ids) {
    const { rows } = await db.query('SELECT id, name FROM users WHERE id IN (?)', [ids]);
    return rows;
  },

  async updatePasswordHash(db, id, passwordHash) {
    await db.query('UPDATE users SET password_hash = ?, updated_at = NOW(6) WHERE id = ?', [passwordHash, id]);
  },

  async remove(db, id) {
    const { rowCount } = await db.query('DELETE FROM users WHERE id = ?', [id]);
    return rowCount > 0;
  },
};
