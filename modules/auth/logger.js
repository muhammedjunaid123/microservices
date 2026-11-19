import pino from "pino";

export const logger = pino({
    level: process.env.LOG_LEVEL || "info",

    base: {
        service: process.env.SERVICE_NAME
    },

    timestamp: pino.stdTimeFunctions.isoTime,

    redact: [
        "password",
        "token",
        "authorization",
        "headers.authorization"
    ]
});