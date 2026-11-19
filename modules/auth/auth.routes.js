import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { parse } from "./shared/http.js";

const email = z.string().trim().toLowerCase().pipe(z.email().max(254));

const registerSchema = z.strictObject({
  name: z.string().trim().min(1).max(100),
  email,
  password: z.string().min(8).max(128),
});

const loginSchema = z.strictObject({
  email,
  password: z.string().min(1).max(128),
});

const refreshSchema = z.strictObject({
  refreshToken: z.string().min(1).max(256),
});

export function createAuthRouter({ authService, config }) {
  const router = Router();

  // Much stricter than the global limit. Signups always count (spam); logins count only
  // when they fail (password guessing), so a legitimate user is never locked out.
  const strictLimit = (options) =>
    rateLimit({
      windowMs: config.AUTH_RATE_LIMIT_WINDOW_MS,
      limit: config.AUTH_RATE_LIMIT_MAX,
      standardHeaders: "draft-8",
      legacyHeaders: false,
      message: {
        error: {
          code: "RATE_LIMITED",
          message: "Too many attempts, try again later",
        },
      },
      ...options,
    });
  const registerLimit = strictLimit();
  const loginLimit = strictLimit({ skipSuccessfulRequests: true });

  // POST /auth/register  { name, email, password }
  router.post("/register", registerLimit, async (req, res) => {
    res
      .status(201)
      .json(await authService.register(parse(registerSchema, req.body)));
  });

  // POST /auth/login  { email, password }
  router.post("/login", loginLimit, async (req, res) => {
    res.json(await authService.login(parse(loginSchema, req.body)));
  });

  // POST /auth/refresh  { refreshToken }
  router.post("/refresh", async (req, res) => {
    res.json(
      await authService.refresh(parse(refreshSchema, req.body).refreshToken),
    );
  });

  // POST /auth/logout  { refreshToken }
  router.post("/logout", async (req, res) => {
    await authService.logout(parse(refreshSchema, req.body).refreshToken);
    res.status(204).end();
  });

  return router;
}
