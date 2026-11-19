import { randomUUID } from "node:crypto";

// Private to the blog module. Stores only authorId, NOT the whole user
// (user data belongs to the user module).
const COLUMNS = `id, author_id AS authorId, title, content,
  created_at AS createdAt, updated_at AS updatedAt`;

const EPOCH = "CAST('1970-01-01' AS DATETIME(6))";

// Microseconds since epoch, as text: an exact pagination key (JS Dates only keep milliseconds).
const CURSOR_TS = `CAST(TIMESTAMPDIFF(MICROSECOND, ${EPOCH}, created_at) AS CHAR) AS cursorTs`;

export const blogRepository = {
  async create(db, { authorId, title, content }) {
    const id = randomUUID();
    await db.query(
      "INSERT INTO blog_posts (id, author_id, title, content) VALUES (?, ?, ?, ?)",
      [id, authorId, title, content],
    );
    return this.findById(db, id);
  },

  // Keyset pagination: stable and fast at any depth, unlike OFFSET.
  async findPage(db, { limit, after }) {
    const ts = after?.ts ?? null;
    const { rows } = await db.query(
      `SELECT ${COLUMNS}, ${CURSOR_TS} FROM blog_posts
       WHERE ? IS NULL
          OR (created_at, id) < (TIMESTAMPADD(MICROSECOND, CAST(? AS SIGNED), ${EPOCH}), ?)
       ORDER BY created_at DESC, id DESC
       LIMIT ?`,
      [ts, ts, after?.id ?? null, limit],
    );
    return rows;
  },

  async findById(db, id) {
    const { rows } = await db.query(
      `SELECT ${COLUMNS} FROM blog_posts WHERE id = ?`,
      [id],
    );
    return rows[0] ?? null;
  },

  // The author_id condition makes "is this your post?" part of the write itself (no race).
  async updateOwned(db, { id, authorId, title, content }) {
    const { rowCount } = await db.query(
      `UPDATE blog_posts
       SET title = COALESCE(?, title), content = COALESCE(?, content), updated_at = NOW(6)
       WHERE id = ? AND author_id = ?`,
      [title ?? null, content ?? null, id, authorId],
    );
    return rowCount > 0 ? this.findById(db, id) : null;
  },

  async removeOwned(db, { id, authorId }) {
    const { rowCount } = await db.query(
      "DELETE FROM blog_posts WHERE id = ? AND author_id = ?",
      [id, authorId],
    );
    return rowCount > 0;
  },

  async removeByAuthor(db, authorId) {
    await db.query("DELETE FROM blog_posts WHERE author_id = ?", [authorId]);
  },
};
