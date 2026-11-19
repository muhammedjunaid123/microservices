// PUBLIC API of the user module.
// Other modules may use ONLY what this factory returns, never user.repository.js etc.
import path from "node:path";
import { createUserService } from "./user.service.js";
import { createUserRouter } from "./user.routes.js";

export const userMigrations = {
  module: "user",
  dir: path.join(import.meta.dirname, "migrations"),
};

export function createUserModule({ db, eventBus, logger, requireAuth }) {
  const userService = createUserService({ db, eventBus, logger });
  return {
    router: createUserRouter({ userService, requireAuth, logger }),
    // The narrow API other modules are allowed to call. Keep it small: everything listed
    // here becomes a contract that would turn into an HTTP endpoint if this module
    // were ever extracted into its own service (compare user-service/routes.js).
    // api: {
    //   createUser: userService.createUser,
    //   verifyCredentials: userService.verifyCredentials,
    //   exists: userService.exists,
    //   getNamesByIds: userService.getNamesByIds,
    // },
    userService,
  };
}
