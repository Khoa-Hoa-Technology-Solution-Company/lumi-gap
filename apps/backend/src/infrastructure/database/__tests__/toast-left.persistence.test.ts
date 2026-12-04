import { afterAll, describe, expect, it } from "vitest";
import { getPrisma } from "../prisma.js";

/**
 * PostgreSQL 16.12 can fail with "invalid byte sequence for encoding UTF8" when LEFT()/substring() cuts a compressed
 * (TOAST) text: it decompresses only a byte slice, which may end in the middle of a Vietnamese character. A scheduled
 * AI post broke the whole forum list this way. Raw SQL excerpts therefore use LEFT(column || '', n), which decompresses
 * the full value first. This test keeps that pattern honest on the real database (temporary table only).
 */
const WORDS = ["trước", "được", "nghiên", "cứu", "mô", "hình", "học", "sâu", "dữ", "liệu", "đánh", "giá", "kết", "quả", "tối", "ưu", "thuật", "toán", "ứng", "dụng", "giảng", "dạy", "x", "ab"];

function vietnameseText(seed: number): string {
  let state = seed;
  const words: string[] = [];
  for (let index = 0; index < 600; index++) {
    state = (state * 1103515245 + 12345) % 2147483648;
    words.push(WORDS[state % WORDS.length]!);
  }
  return words.join(" ");
}

afterAll(async () => { await getPrisma().$disconnect(); });

describe("LEFT() on compressed Vietnamese text", () => {
  it("returns whole characters when the value is decompressed first", async () => {
    const texts = Array.from({ length: 60 }, (_, index) => vietnameseText(index + 1));
    const excerpts = await getPrisma().$transaction(async (tx) => {
      await tx.$executeRawUnsafe("CREATE TEMP TABLE toast_left_check (k int, body text) ON COMMIT DROP");
      for (const [k, body] of texts.entries()) await tx.$executeRaw`INSERT INTO toast_left_check (k, body) VALUES (${k}, ${body})`;
      return tx.$queryRaw<Array<{ k: number; excerpt: string }>>`SELECT k, LEFT(body || '', 240) AS excerpt FROM toast_left_check ORDER BY k`;
    }, { timeout: 30_000 });
    expect(excerpts).toHaveLength(texts.length);
    for (const row of excerpts) expect(row.excerpt).toBe([...texts[row.k]!].slice(0, 240).join(""));
  });
});
