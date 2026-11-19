import express from "express";
import helmet from "helmet";
import cors from "cors";
import { rateLimit } from "express-rate-limit";
import { errorHandler, notFoundHandler, requestLogger } from "./shared/http.js";
import { createUserModule } from "./index.js";
import { loadConfig } from "./config.js";
import { createLogger } from "./shared/logger.js";
import { createPool } from "./shared/db.js";
import { runMigrations } from "./shared/migrate.js";
import { userMigrations } from "./index.js";
import { startUserGrpcServer } from "./server.js";

//env
const config = loadConfig();

//logger
const logger = createLogger({
  level: config.LOG_LEVEL,
  name: "modular-monolith",
});

//db
const db = createPool(config, logger);

//migration
await runMigrations(db, [userMigrations], logger);

//change with rabbit MQ
const eventBus = {};

//auth middleware
const requireAuth = (req, res, next) => {
  next();
};

const user = createUserModule({ db, eventBus, logger, requireAuth });

const app = express();

// Hide backend technology details (Express, Django, Laravel, etc.) from HTTP response headers.
app.disable("x-powered-by");

app.set("trust proxy", config.TRUST_PROXY ?? 1); // needed for correct client IPs behind a load balancer

app.use(requestLogger(logger));

app.use(helmet());
app.use(
  cors({
    // Empty list = no cross-origin browser access at all.
    origin: config.CORS_ORIGINS == "*" ? true : config.CORS_ORIGINS,
    methods: ["GET", "POST", "PATCH", "DELETE"],
    allowedHeaders: ["Authorization", "Content-Type", "X-Request-Id"],
    maxAge: 600,
  }),
);

app.get("/health/live", (req, res) => res.json({ status: "ok" }));
app.get("/health/ready", async (req, res) => {
  if (shuttingDown) return res.status(503).json({ status: "shutting_down" });
  try {
    await db.query("SELECT 1");
    res.json({ status: "ok" });
  } catch (err) {
    req.log.warn({ err }, "readiness check failed");
    res.status(503).json({ status: "unavailable" });
  }
});

app.use(
  rateLimit({
    windowMs: config.RATE_LIMIT_WINDOW_MS ?? 30,
    limit: config.RATE_LIMIT_MAX ?? 30,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: {
      error: { code: "RATE_LIMITED", message: "Too many requests" },
    },
  }),
);
app.use(express.json({ limit: config.BODY_LIMIT }));

app.use("/", user.router);

app.use(notFoundHandler);
app.use(errorHandler);

let shuttingDown = false;
startUserGrpcServer(user.userService);

const server = app.listen(config.PORT, () => {
  logger.info(
    { port: config.PORT, env: config.NODE_ENV },
    "modular monolith listening",
  );
});
// Guard against slow-loris style clients; keep-alive longer than typical LB idle timeouts.
server.requestTimeout = 30_000;
server.headersTimeout = 20_000;
server.keepAliveTimeout = 65_000;

// Graceful shutdown: stop taking new requests, finish in-flight ones, then close the DB.
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, "shutting down");
  setTimeout(() => {
    logger.error("graceful shutdown timed out; forcing exit");
    process.exit(1);
  }, config.SHUTDOWN_TIMEOUT_MS).unref();

  server.close(async () => {
    await db.end();
    logger.info("shutdown complete");
    process.exit(0);
  });
  server.closeIdleConnections();
}

process.on("unhandledRejection", (err) => {
  logger.fatal({ err }, "unhandled promise rejection");
  process.exit(1);
});
process.on("uncaughtException", (err) => {
  logger.fatal({ err }, "uncaught exception");
  process.exit(1);
});

if (config.NODE_ENV === "production" && !config.DATABASE_SSL) {
  // Acceptable only when the DB is on a private network (as in docker-compose).
  logger.warn("DATABASE_SSL is off in production");
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
