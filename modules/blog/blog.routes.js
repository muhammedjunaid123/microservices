import { Router } from 'express';
import { z } from 'zod';
import { parse } from './shared/http.js';

const idParams = z.object({ id: z.uuid() });

const listQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().max(200).optional(),
});

const title = z.string().trim().min(1).max(200);
const content = z.string().trim().min(1).max(50_000);

const createSchema = z.strictObject({ title, content });

const updateSchema = z
  .strictObject({ title: title.optional(), content: content.optional() })
  .refine((body) => body.title !== undefined || body.content !== undefined, 'Provide a title or content');

export function createBlogRouter({ blogService, requireAuth }) {
  const router = Router();

  // GET /posts?limit=20&cursor=...  (public)
  router.get('/', async (req, res) => {
    res.json(await blogService.listPosts(parse(listQuery, req.query)));
  });

  // GET /posts/:id  (public)
  router.get('/:id', async (req, res) => {
    res.json(await blogService.getPost(parse(idParams, req.params).id));
  });

  // POST /posts  { title, content }  (logged-in users only)
  router.post('/', requireAuth, async (req, res) => {
    res.status(201).json(await blogService.createPost(req.userId, parse(createSchema, req.body)));
  });

  // PATCH /posts/:id  { title?, content? }  (author only)
  router.patch('/:id', requireAuth, async (req, res) => {
    const { id } = parse(idParams, req.params);
    res.json(await blogService.updatePost(req.userId, id, parse(updateSchema, req.body)));
  });

  // DELETE /posts/:id  (author only)
  router.delete('/:id', requireAuth, async (req, res) => {
    await blogService.deletePost(req.userId, parse(idParams, req.params).id);
    res.status(204).end();
  });

  return router;
}
