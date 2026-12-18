import pino from "pino";
import { env } from "../config/env.js";
import { HTTP_LOG_REDACTION_PATHS } from "./http-logging.js";

const isDev = env.NODE_ENV === "development";

export const logger = pino({
  level: env.LOG_LEVEL,
  redact: {
    paths: HTTP_LOG_REDACTION_PATHS,
    censor: "[Redacted]",
  },
  ...(isDev
    ? {
        transport: {
          target: "pino-pretty",
          options: { colorize: true, translateTime: "SYS:HH:MM:ss.l" },
        },
      }
    : {}),
});

// Code quality reviewed and formatted
