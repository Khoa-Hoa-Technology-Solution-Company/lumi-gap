/** pino-http passes its standard serialized request; keep the route without query credentials. */
export function safeHttpLogRequest<T extends { url?: string }>(request: T) {
  return { ...request, url: request.url?.split("?")[0] };
}

export const HTTP_LOG_REDACTION_PATHS = [
  "req.headers.authorization",
  "req.headers.cookie",
  "request.headers.authorization",
  "request.headers.cookie",
  "req.headers.referer",
  "request.headers.referer",
  "res.headers.location",
  "req.query",
  "request.query",
];
