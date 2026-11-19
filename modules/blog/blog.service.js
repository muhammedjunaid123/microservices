// BLOG MODULE — business logic.
// Owns the `blog_posts` table. Posts store only `authorId`; author names belong to the
// user module and are fetched through `userApi` when a response is built.
import { blogRepository } from "./blog.repository.js";
import { badRequest, forbidden, notFound } from "./shared/errors.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Keyset pagination cursor: an opaque base64 string of [created_at in µs, id] of the last
// post on the page. The next page is "everything older than that", which stays correct
// and fast even while new posts are being added (unlike LIMIT/OFFSET).
const encodeCursor = (post) =>
  Buffer.from(JSON.stringify([post.cursorTs, post.id])).toString("base64url");

function decodeCursor(cursor) {
  try {
    const [ts, id] = JSON.parse(
      Buffer.from(cursor, "base64url").toString("utf8"),
    );
    if (/^\d{1,18}$/.test(ts) && UUID.test(id)) return { ts, id };
  } catch {
    // fall through
  }
  throw badRequest("Invalid cursor");
}

export function createBlogService({ db, userApi, logger }) {
  // Attach author names by ASKING the user module (no cross-module DB join),
  // in one batched call per request rather than one per post.
  async function withAuthors(posts) {
    const names = await userApi.getNamesByIds(
      {
        ids: posts.map((p) => p.authorId),
      },
      (error, response) => {
        if (error) {
          logger.error({ error }, "gRPC request failed");
          return;
        }

        logger.info({ response }, "Users received");
      },
    );

    return posts.map(({ authorId, cursorTs, ...post }) => ({
      ...post,
      author: { id: authorId, name: names.get(authorId) ?? null },
    }));
  }

  // Tells "doesn't exist" (404) apart from "not yours" (403) after an owned write found nothing.
  async function ownershipError(id) {
    return (await blogRepository.findById(db, id))
      ? forbidden("You can only modify your own posts")
      : notFound("Post not found");
  }

  return {
    async listPosts({ limit, cursor }) {
      const rows = await blogRepository.findPage(db, {
        limit: limit + 1, // one extra row tells us whether another page exists
        after: cursor ? decodeCursor(cursor) : null,
      });
      const page = rows.slice(0, limit);
      return {
        data: await withAuthors(page),
        nextCursor: rows.length > limit ? encodeCursor(page.at(-1)) : null,
      };
    },

    async getPost(id) {
      const post = await blogRepository.findById(db, id);
      if (!post) throw notFound("Post not found");
      return (await withAuthors([post]))[0];
    },

    async createPost(authorId, { title, content }) {
      // The access token may outlive a deleted account by a few minutes.
      if (!(await userApi.exists(authorId)))
        throw forbidden("Account no longer exists");
      const post = await blogRepository.create(db, {
        authorId,
        title,
        content,
      });
      return (await withAuthors([post]))[0];
    },

    async updatePost(authorId, id, changes) {
      const post = await blogRepository.updateOwned(db, {
        id,
        authorId,
        ...changes,
      });
      if (!post) throw await ownershipError(id);
      return (await withAuthors([post]))[0];
    },

    async deletePost(authorId, id) {
      if (!(await blogRepository.removeOwned(db, { id, authorId })))
        throw await ownershipError(id);
    },

    removePostsByAuthor: (tx, authorId) =>
      blogRepository.removeByAuthor(tx, authorId),
  };
}
