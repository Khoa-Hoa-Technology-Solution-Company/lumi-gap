import { once } from "node:events";
import { randomBytes } from "node:crypto";
import { Writable } from "node:stream";
import express from "express";
import pino from "pino";
import { pinoHttp } from "pino-http";
import { expect, it } from "vitest";
import { HTTP_LOG_REDACTION_PATHS, safeHttpLogRequest } from "../http-logging.js";

it("keeps callback credentials, cookie, authorization and redirect/referrer codes out of HTTP logs", async () => {
  const privateValue = randomBytes(24).toString("hex");
  let output = "";
  const stream = new Writable({ write(chunk, _encoding, done) { output += String(chunk); done(); } });
  const logger = pino({ redact: { paths: HTTP_LOG_REDACTION_PATHS, censor: "[Redacted]" } }, stream);
  const app = express();
  app.use(pinoHttp({ logger, serializers: { req: safeHttpLogRequest } }));
  app.get("/callback", (_req, res) => res.redirect(`/done?code=${privateValue}`));
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Test server address unavailable");
    await fetch(`http://127.0.0.1:${address.port}/callback?code=${privateValue}&state=${privateValue}`, {
      redirect: "manual", headers: { authorization: `Bearer ${privateValue}`, cookie: `state=${privateValue}`, referer: `http://localhost/done?code=${privateValue}` },
    });
    expect(output).toContain('"url":"/callback"');
    expect(output).not.toContain(privateValue);
    expect(output).toContain("[Redacted]");
  } finally { await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
});
