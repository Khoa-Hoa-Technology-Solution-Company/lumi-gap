import { assertPublicHttpsUrl, fetchPublicBytes } from "../../infrastructure/public-fetch.js";

export interface FeedItem { title: string; link: string; summary: string; publishedAt: Date | null; source: string }

/** Rejects anything but a public HTTPS URL without credentials. */
export function assertFeedUrl(value: string): URL {
  try {
    return assertPublicHttpsUrl(value);
  } catch {
    throw new Error("Feeds must be public HTTPS URLs");
  }
}

async function fetchPublicText(value: string): Promise<string> {
  assertFeedUrl(value);
  const { data } = await fetchPublicBytes(value, {
    accept: "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9",
    maxBytes: 2 * 1024 * 1024,
    timeoutMs: 12_000,
    maxRedirects: 2,
  });
  return data.toString("utf8");
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " " };

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code: string) => {
    if (code.startsWith("#x") || code.startsWith("#X")) return String.fromCodePoint(Number.parseInt(code.slice(2), 16));
    if (code.startsWith("#")) return String.fromCodePoint(Number.parseInt(code.slice(1), 10));
    return ENTITIES[code.toLowerCase()] ?? match;
  });
}

/** Text content: drops CDATA wrappers, HTML tags and extra whitespace. */
function plain(text: string | undefined): string {
  if (!text) return "";
  const unwrapped = text.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
  return decodeEntities(decodeEntities(unwrapped).replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

function tag(block: string, names: string[]): string | undefined {
  for (const name of names) {
    const match = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i"));
    if (match) return match[1];
  }
  return undefined;
}

function safeLink(value: string | undefined, base: string): string | null {
  if (!value) return null;
  try {
    const url = new URL(decodeEntities(value.trim()), base);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

/** Parses RSS 2.0 and Atom items. Tolerant by design: a malformed item is skipped, not fatal. */
export function parseFeed(xml: string, feedUrl: string): FeedItem[] {
  const source = plain(tag(xml.replace(/<(item|entry)[\s>][\s\S]*$/i, ""), ["title"])) || new URL(feedUrl).hostname;
  const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) ?? xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) ?? [];
  const items: FeedItem[] = [];
  for (const block of blocks) {
    const title = plain(tag(block, ["title"]));
    const atomLink = block.match(/<link\b[^>]*rel=["']alternate["'][^>]*href=["']([^"']+)["']/i)?.[1]
      ?? block.match(/<link\b[^>]*href=["']([^"']+)["']/i)?.[1];
    const link = safeLink(plain(tag(block, ["link"])) || atomLink, feedUrl);
    if (!title || !link) continue;
    const dateText = plain(tag(block, ["pubDate", "published", "updated", "dc:date"]));
    const date = dateText ? new Date(dateText) : null;
    items.push({
      title: title.slice(0, 300),
      link,
      summary: plain(tag(block, ["description", "summary", "content:encoded", "content"])).slice(0, 600),
      publishedAt: date && !Number.isNaN(date.getTime()) ? date : null,
      source: source.slice(0, 120),
    });
  }
  return items;
}

/** Fresh items from all feeds; a failing feed is reported, never fatal. */
export async function readFeeds(urls: string[], options: { since: Date; perFeed: number }): Promise<{ items: FeedItem[]; errors: string[] }> {
  const results = await Promise.allSettled(urls.map(async (url) => parseFeed(await fetchPublicText(url), url)));
  const items: FeedItem[] = [];
  const errors: string[] = [];
  results.forEach((result, index) => {
    if (result.status === "rejected") {
      errors.push(`${new URL(urls[index]!).hostname}: ${result.reason instanceof Error ? result.reason.message : "unreadable"}`);
      return;
    }
    items.push(...result.value
      .filter((item) => !item.publishedAt || item.publishedAt >= options.since)
      .slice(0, options.perFeed));
  });
  return { items, errors };
}
