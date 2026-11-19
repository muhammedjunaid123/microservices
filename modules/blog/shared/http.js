import { randomUUID } from 'node:crypto';
import { pinoHttp } from 'pino-http';
import { ZodError } from 'zod';
import { AppError, badRequest } from './errors.js';

const SAFE_REQUEST_ID = /^[\w-]{1,64}$/;

// Logs every request and tags it with an id (reused from the caller when it looks safe),
// which is echoed back in the X-Request-Id header for support/debugging.
export function requestLogger(logger) {
  return pinoHttp({
    logger,
    genReqId(req, res) {
      const incoming = req.headers['x-request-id'];
      const id = typeof incoming === 'string' && SAFE_REQUEST_ID.test(incoming) ? incoming : randomUUID();
      res.setHeader('X-Request-Id', id);
      return id;
    },
    autoLogging: { ignore: (req) => req.url.startsWith('/health') },
    customLogLevel: (req, res, err) => (err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info'),
    serializers: {
      req: (req) => ({ id: req.id, method: req.method, url: req.url }),
      res: (res) => ({ statusCode: res.statusCode }),
    },
  });
}

// Validate untrusted input against a zod schema; throws a 400 with field-level details.
export function parse(schema, data) {
  const result = schema.safeParse(data ?? {});
  if (!result.success) throw toBadRequest(result.error);
  return result.data;
}

function toBadRequest(zodError) {
  return badRequest(
    'Validation failed',
    zodError.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
  );
}

export function notFoundHandler(req, res) {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Route not found', requestId: req.id } });
}

// Express recognises error handlers by their 4 arguments, so `next` must stay.
// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  let error = err;
  if (err instanceof ZodError) error = toBadRequest(err);
  // Errors raised by express.json() (malformed JSON, payload too large, ...)
  else if (err?.type === 'entity.parse.failed') error = badRequest('Malformed JSON body');
  else if (typeof err?.status === 'number' && err.status < 500 && err.expose) {
    error = new AppError(err.status, err.status === 413 ? 'PAYLOAD_TOO_LARGE' : 'BAD_REQUEST', err.message);
  }

  if (!(error instanceof AppError)) {
    req.log.error({ err }, 'unhandled error');
    return res
      .status(500)
      .json({ error: { code: 'INTERNAL_ERROR', message: 'Internal server error', requestId: req.id } });
  }

  res.status(error.status).json({
    error: { code: error.code, message: error.message, details: error.details, requestId: req.id },
  });
}
