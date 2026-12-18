import { describe, expect, it } from "vitest";
import { truncateAtWord } from "../truncate-at-word";

describe("truncateAtWord", () => {
  it("returns short text unchanged", () => {
    expect(truncateAtWord("short text", 100)).toBe("short text");
    expect(truncateAtWord("a".repeat(100), 100)).toBe("a".repeat(100));
  });

  it("cuts at the last whitespace so the result with the ellipsis fits", () => {
    const out = truncateAtWord("one two three four five", 15);
    expect(out).toBe("one two three…");
    expect(out.length).toBeLessThanOrEqual(15);
  });

  it("does not cut Vietnamese text mid-word", () => {
    const text = "Đánh giá khả năng tái lập của các mô hình học sâu trên một bộ dữ liệu mới về chẩn đoán hình ảnh y khoa";
    const out = truncateAtWord(text, 60);
    expect(out.length).toBeLessThanOrEqual(60);
    expect(out.endsWith("…")).toBe(true);
    expect(text.startsWith(out.slice(0, -1))).toBe(true);
    expect(text[out.length - 1]).toBe(" ");
  });

  it("trims trailing punctuation before the ellipsis", () => {
    expect(truncateAtWord("alpha beta, gamma delta", 14)).toBe("alpha beta…");
  });

  it("hard cuts when there is no whitespace", () => {
    expect(truncateAtWord("abcdefghijklmnop", 8)).toBe("abcdefg…");
  });
});
