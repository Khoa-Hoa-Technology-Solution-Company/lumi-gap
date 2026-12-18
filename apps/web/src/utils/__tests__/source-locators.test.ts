import { describe, expect, it } from "vitest";
import { withoutSourceLocators } from "../source-locators";

const id = "3f2a1b4c-0000-4000-8000-00000000000a";
const other = "3f2a1b4c-0000-4000-8000-00000000000b";

// Same cases as apps/flutter_mobile/test/source_locators_test.dart.
describe("withoutSourceLocators", () => {
  it.each([
    [`Small samples [1] (abstract, PDF page unavailable, chunk ${id}).`, "Small samples [1] (abstract)."],
    [`Shown in [2] (PDF page 5, chunk ID: \`${id}\`).`, "Shown in [2] (PDF page 5)."],
    [`Both (chunks ${id}, ${other}) agree.`, "Both agree."],
    [`Both (chunk ${id} and chunk ${other}; abstract) agree.`, "Both (abstract) agree."],
    [`Mẫu nhỏ (tóm tắt, trang PDF không có, chunk ${id} và ${other}).`, "Mẫu nhỏ (tóm tắt)."],
    [`Tóm tắt [1] (đoạn nguồn ${id} và đoạn ${other}) báo cáo.`, "Tóm tắt [1] báo cáo."],
  ])("%s", (text, expected) => expect(withoutSourceLocators(text)).toBe(expected));

  it("leaves other text exactly as it is", () => {
    const text = `- [ ] A chunk of text ( , ) () and id ${id}`;
    expect(withoutSourceLocators(text)).toBe(text);
  });
});
