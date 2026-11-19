// USER MODULE — business logic.
// Owns the `users` table and password hashes. Password hashes never leave this module:
// every function returns the *public* user ({ id, name, email, createdAt }).
import { userRepository } from "./user.repository.js";
import {
  burnPasswordCheck,
  hashPassword,
  needsRehash,
  verifyPassword,
} from "./password.js";
import { withTransaction } from "./shared/db.js";
import { conflict, notFound, ER_DUP_ENTRY } from "./shared/errors.js";

export function createUserService({ db, eventBus, logger }) {
  return {
    // Creates an account.
    //
    // `afterCreate(tx, user)` lets the caller do more work in the SAME database transaction.
    // The auth module uses it to store the first refresh token, so "register" is all-or-nothing:
    // never a user without a session, never a session without a user.
    // (In the microservices version this guarantee is gone — see auth-service/service.js.)
    async createUser({ name, email, password }, { afterCreate } = {}) {
      // 1. Hash BEFORE opening the transaction: scrypt is deliberately slow (~100 ms),
      //    and we don't want to hold a pooled DB connection while it runs.
      const passwordHash = await hashPassword(password);
      try {
        return await withTransaction(db, async (tx) => {
          // 2. Insert the user. The UNIQUE(email) index rejects duplicates atomically,
          //    which is safer than "SELECT then INSERT" (two requests could race).
          const user = await userRepository.create(tx, {
            name,
            email,
            passwordHash,
          });
          // 3. Let the caller add its own rows in the same transaction.
          const extra = afterCreate ? await afterCreate(tx, user) : undefined;
          return { user, extra };
        });
      } catch (err) {
        if (err.code === ER_DUP_ENTRY)
          throw conflict("Email is already registered");
        throw err;
      }
    },

    // Used by the auth module to check login credentials. Returns the public user or null.
    async verifyCredentials(email, password) {
      const user = await userRepository.findByEmailWithHash(db, email);
      if (!user) {
        // Unknown email: still spend the time of a password check, so an attacker can't
        // tell "no such account" from "wrong password" by measuring response time.
        await burnPasswordCheck(password);
        return null;
      }
      const { passwordHash, ...publicUser } = user;
      if (!(await verifyPassword(password, passwordHash))) return null;

      if (needsRehash(passwordHash)) {
        // Hash parameters were raised since this password was stored. We have the plaintext
        // right now, so upgrade the hash transparently. A failure here must not block login.
        await userRepository
          .updatePasswordHash(db, user.id, await hashPassword(password))
          .catch((err) =>
            logger.warn({ err, userId: user.id }, "password rehash failed"),
          );
      }
      logger.info({ publicUser }, "publicUser");
      return publicUser;
    },

    getUserById: (id) => {
      userRepository.findById(db, id);
    },

    async exists(id) {
      return (await userRepository.findById(db, id)) !== null;
    },

    // Batch lookup so callers listing many records don't do one query per record (no N+1).
    async getNamesByIds(ids) {
      const unique = [...new Set(ids)];
      if (unique.length === 0) return new Map();
      const rows = await userRepository.findNamesByIds(db, unique);
      return new Map(rows.map((r) => [r.id, r.name]));
    },

    // Deletes the account. FLOW:
    //   1. open a transaction
    //   2. delete the users row
    //   3. publish `user.deleted` — the auth module deletes the user's refresh tokens and the
    //      blog module deletes their posts, all using the SAME transaction (`tx`)
    //   4. commit: everything disappears together, or (on any error) nothing does
    // The user module never imports auth or blog; it only announces what happened.
    async deleteUser(id) {
      await withTransaction(db, async (tx) => {
        if (!(await userRepository.remove(tx, id)))
          throw notFound("User not found");
        await eventBus.publish("user.deleted", { userId: id }, { tx });
      });
    },
  };
}
