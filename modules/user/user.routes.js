import { Router } from "express";
import { notFound } from "./shared/errors.js";

export function createUserRouter({ userService, requireAuth, logger }) {
  const router = Router();
  router.use(requireAuth);

  // GET /users/me
  router.get("/me", async (req, res) => {
    logger.info({ id: req.userId ?? 0 }, "userId from /me");
    const user = await userService.getUserById(req.userId);
    if (!user) throw notFound("User not found");
    res.json(user);
  });

  // DELETE /users/me
  router.delete("/me", async (req, res) => {
    await userService.deleteUser(req.userId);
    res.status(204).end();
  });

  return router;
}
