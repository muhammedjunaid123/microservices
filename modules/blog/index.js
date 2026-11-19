// PUBLIC API of the blog module.
import path from "node:path";
import { createBlogService } from "./blog.service.js";
import { createBlogRouter } from "./blog.routes.js";

export const blogMigrations = {
  module: "blog",
  dir: path.join(import.meta.dirname, "migrations"),
};

export function createBlogModule({
  db,
  eventBus,
  userApi,
  requireAuth,
  logger,
}) {
  const blogService = createBlogService({ db, userApi, logger });

  // When a user is deleted, clean up their posts.
  // The user module doesn't know the blog module exists.
  // eventBus.subscribe('user.deleted', ({ userId }, { tx }) => blogService.removePostsByAuthor(tx, userId));

  return { router: createBlogRouter({ blogService, requireAuth }) };
}
