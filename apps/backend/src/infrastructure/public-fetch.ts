import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { request } from "node:https";
import { isPublicAiAddress } from "../modules/user-ai/provider-http.js";

export interface PublicFetchOptions {
  accept: string;
  maxBytes: number;
  timeoutMs: number;
  maxRedirects?: number;
}

/** Rejects anything but an HTTPS URL without credentials. */
export function assertPublicHttpsUrl(value: string): URL {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password) throw new Error("Only public HTTPS URLs are allowed");
  return url;
}

/**
 * GET a public HTTPS URL. DNS is resolved once, every address must be public, and the connection is pinned to the
 * checked address so a second lookup cannot point it at the private network (same guard as AI provider calls).
 * Redirects are followed (re-checked) up to `maxRedirects`; the body is capped at `maxBytes`.
 */
export async function fetchPublicBytes(value: string, options: PublicFetchOptions, redirects = 0): Promise<{ data: Buffer; contentType: string | null }> {
  const url = assertPublicHttpsUrl(value);
  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  const addresses = isIP(hostname) ? [{ address: hostname, family: isIP(hostname) }] : await lookup(hostname, { all: true });
  if (!addresses.length || addresses.some((item) => !isPublicAiAddress(item.address))) throw new Error("Host is not on the public internet");
  const pinned = addresses[0]!;
  return await new Promise((resolve, reject) => {
    const req = request(url, {
      method: "GET",
      headers: { accept: options.accept, "user-agent": "LumiGap/1.0" },
      lookup: (_host, lookupOptions, callback) => {
        if (typeof lookupOptions === "object" && lookupOptions.all) callback(null, [pinned] as never);
        else callback(null, pinned.address, pinned.family);
      },
    }, (res) => {
      const status = res.statusCode ?? 0;
      if (status >= 300 && status < 400 && res.headers.location && redirects < (options.maxRedirects ?? 2)) {
        res.resume();
        fetchPublicBytes(new URL(res.headers.location, url).toString(), options, redirects + 1).then(resolve, reject);
        return;
      }
      if (status < 200 || status >= 300) { res.resume(); reject(new Error(`Remote server answered HTTP ${status}`)); return; }
      const chunks: Buffer[] = [];
      let bytes = 0;
      res.on("data", (chunk: Buffer) => {
        bytes += chunk.length;
        if (bytes > options.maxBytes) req.destroy(new Error("Response is too large"));
        else chunks.push(chunk);
      });
      res.on("end", () => resolve({ data: Buffer.concat(chunks), contentType: res.headers["content-type"] ?? null }));
      res.on("error", reject);
    });
    req.setTimeout(options.timeoutMs, () => req.destroy(new Error("Request timed out")));
    req.on("error", reject);
    req.end();
  });
}
