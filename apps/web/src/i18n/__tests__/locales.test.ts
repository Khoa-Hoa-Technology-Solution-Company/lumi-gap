import { readdirSync, readFileSync } from "node:fs";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { beforeAll, describe, expect, it } from "vitest";
import {
  englishDictionary,
  loadDictionary,
  type TranslationKey,
} from "../locales";
import { resolveInitialLanguage, UI_LANGUAGES } from "../index";
import { studentOnboardingStrings } from "../locales/student-onboarding";
import knownMissingUiTranslations from "./known-missing-ui-translations.json";

const TRANSLATABLE_ATTRIBUTES = new Set(["placeholder", "aria-label", "title", "alt"]);
const TEXT_PROPS = new Set([
  "label",
  "title",
  "description",
  "subtitle",
  "emptyText",
  "actionLabel",
  "helperText",
  "placeholder",
  "message",
  "successMessage",
  "errorMessage",
]);
const SKIP_SOURCE_PATTERNS = [/__tests__/, /\.(test|spec)\.[jt]sx?$/, /components[\\/]ui/, /i18n[\\/]locales/, /vite-env\.d\.ts$/, /(screening|collaborative-library|mentor-access|library-|analysis-set)/];

beforeAll(async () => { await loadDictionary("en"); });

describe("UI i18n dictionaries", () => {
  it("keeps navigation and mentor labels localized after all dictionary merges", async () => {
    const vi = await loadDictionary("vi");
    const expected = {
      "AI Review": "Phản biện bằng AI",
      "Format Check": "Kiểm tra định dạng",
      "Search papers, topics, authors…": "Tìm bài báo, chủ đề, tác giả…",
      "Academic profile": "Hồ sơ học thuật",
      "Recent projects": "Dự án gần đây",
      "Search available mentors": "Tìm cố vấn đang nhận nhóm",
      "Change language": "Đổi ngôn ngữ",
      "Switch to dark mode": "Chuyển sang chế độ tối",
      "Switch to light mode": "Chuyển sang chế độ sáng",
      "Analyze needs": "Phân tích nhu cầu",
      "Acknowledgments (optional)": "Lời cảm ơn (tùy chọn)",
    };
    for (const [key, label] of Object.entries(expected)) {
      expect(vi[key], key).toBe(label);
      expect(englishDictionary[key], key).toBe(key);
    }
  });

  it("translates project sections and activity into Vietnamese", async () => {
    const vi = await loadDictionary("vi");
    expect(vi["Candidate Research Gaps"]).toBe("Khoảng trống nghiên cứu tiềm năng");
    expect(vi["No research artifacts yet"]).toBe("Chưa có sản phẩm nghiên cứu");
    expect(vi["Research contributions"]).toBe("Đóng góp nghiên cứu");
    for (const key of ["Conceptualization", "Writing - original draft", "Writing - review and editing", "Project administration", "Could not resolve this contribution proposal"]) {
      expect(vi[key]).toBeTruthy();
      expect(vi[key]).not.toBe(key);
    }
    expect(vi["invited a collaborator"]).toBe("đã mời cộng tác viên");
    expect(vi["screened paper{{title}} as {{status}}"]?.match(/\{\{\w+\}\}/g)).toEqual(["{{title}}", "{{status}}"]);
  });
  it("keeps Vietnamese project workflow labels when the English dictionary has a legacy alias", async () => {
    const vi = await loadDictionary("vi");
    expect(englishDictionary["Việc của tôi"]).toBe("My work");
    expect(vi["Việc của tôi"]).toBe("Việc của tôi");
    expect(englishDictionary["Quy trình sàng lọc"]).toBe("Screening workflow");
    expect(vi["Quy trình sàng lọc"]).toBe("Quy trình sàng lọc");
  });
  it("translates onboarding, academic profile and cover controls into Vietnamese", async () => {
    const vietnamese = await loadDictionary("vi");
    const untranslated = Object.keys(studentOnboardingStrings).filter((key) => key !== "· DOI:" && vietnamese[key] === key);
    expect(untranslated).toEqual([]);
    expect(vietnamese["Research Methodology"]).toBe("Phương pháp nghiên cứu");
  });
  it("ships all 11 interface languages used by paper translation", () => {
    expect(UI_LANGUAGES.map((language) => language.code)).toEqual([
      "en",
      "vi",
      "es",
      "fr",
      "de",
      "pt",
      "zh",
      "ja",
      "ko",
      "ru",
      "id",
    ]);
  });

  it("keeps every lazily loaded locale aligned with the English source keys", async () => {
    const sourceKeys = Object.keys(englishDictionary).sort() as TranslationKey[];

    for (const language of UI_LANGUAGES) {
      expect(Object.keys(await loadDictionary(language.code)).sort()).toEqual(sourceKeys);
    }
  }, 15_000);

  it("covers known body text that is easy to miss", () => {
    expect(englishDictionary).toMatchObject({
      "Add Note": "Add Note",
      "Create Paper": "Create Paper",
      "Logging in...": "Logging in...",
      "PDF is awaiting admin approval": "PDF is awaiting admin approval",
      "Queue data unavailable because Redis is unreachable.": "Queue data unavailable because Redis is unreachable.",
      "Save papers or AI reports here for quick access.": "Save papers or AI reports here for quick access.",
      "Search results come from the backend candidate index for the current Data Scope.": "Search results come from the backend candidate index for the current Data Scope.",
    });
  });

  it("translates Mentor decision support and on-demand verification in both source languages", async () => {
    const vi = await loadDictionary("vi");
    expect(englishDictionary["Nhóm chưa biết mình cần hỗ trợ gì"]).toBe("We are not sure what support we need");
    expect(vi["We are not sure what support we need"]).toBe("Nhóm chưa biết mình cần hỗ trợ gì");
    expect(englishDictionary["Xác minh giảng viên theo yêu cầu"]).toBe("Requested Lecturer verification");
    expect(vi["Your academic role and institution are self-declared. Ordinary research does not require approval."]).toBe("Vai trò và đơn vị do bạn tự khai. Nghiên cứu thông thường không cần phê duyệt.");
  });

  it("translates research workspace updates written in either source language", async () => {
    const vi = await loadDictionary("vi");
    expect(englishDictionary["Bỏ đoạn trích khỏi ghi chú"]).toBe("Remove passage from note");
    expect(englishDictionary["Bổ sung từ tab Đóng góp →"]).toBe("Supplement from Contributions →");
    expect(vi["CRediT roles ·"]).toBe("vai trò CRediT ·");
    expect(vi["Save report"]).toBe("Lưu báo cáo");
  });

  it("requires a translation for every new static UI label", () => {
    const repoSrc = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
    const missing = new Set([...collectUiStrings(repoSrc)].filter(text => !Object.hasOwn(englishDictionary, text)));
    // This inventory captures existing gaps. Adding copy requires a dictionary entry;
    // translating or removing existing copy also removes its entry from the inventory.
    const known = new Set(knownMissingUiTranslations);

    expect([...missing].filter(text => !known.has(text)).sort(), "Add these new labels to the locale dictionaries").toEqual([]);
    expect([...known].filter(text => !missing.has(text)).sort(), "Remove resolved entries from the translation inventory").toEqual([]);
  });
});

describe("initial interface language", () => {
  it("keeps a supported language the user selected previously", () => {
    expect(resolveInitialLanguage("fr", ["vi-VN", "en-US"])).toBe("fr");
  });

  it("detects the first supported browser language, including regional tags", () => {
    expect(resolveInitialLanguage(null, ["th-TH", "vi-VN", "en-US"])).toBe("vi");
  });

  it("falls back to English when no browser language is supported", () => {
    expect(resolveInitialLanguage("unsupported", ["th-TH", "ar"])).toBe("en");
  });
});

describe("UI string collection", () => {
  it("collects rendered branches without treating comparison values as copy", () => {
    const strings = new Set<string>();
    scanSourceText("fixture.tsx", `
      const view = <p>{mime === "application/pdf" ? "Download private document" : "Preview image"}</p>;
      const status = <p>{["PENDING", "FAILED"].includes(state) && "Try again"}</p>;
    `, strings);
    expect([...strings].sort()).toEqual(["Download private document", "Preview image", "Try again"]);
  });

  it("still collects translated labels and text returned from mapped items", () => {
    const strings = new Set<string>();
    scanSourceText("fixture.tsx", `
      const view = <>{t("Review decision")}{items.map(item =>
        item.kind === "RELATIONSHIP" ? "Mentorship active" : "Request pending"
      )}</>;
    `, strings);
    expect([...strings].sort()).toEqual(["Mentorship active", "Request pending", "Review decision"]);
  });

  it("ignores computation inputs inside rendered expressions", () => {
    const strings = new Set<string>();
    scanSourceText("fixture.tsx", `
      const view = <>{["authorId", "projectId"].map(key => <span>{labels[key]}</span>)}
        {event.type.startsWith("PLAN_") ? "Plan activity" : "Other activity"}</>;
    `, strings);
    expect([...strings].sort()).toEqual(["Other activity", "Plan activity"]);
  });

  it("does not collect partial keys used by dynamic translation lookups", () => {
    const strings = new Set<string>();
    scanSourceText("fixture.tsx", '<>{t(`academicIdentity.scope.${scope}`)}{t("academicIdentity.availability." + state)}{t(`orcidEvidence.${kind}`)}</>', strings);
    expect([...strings]).toEqual([]);
  });
});

function collectUiStrings(root: string) {
  const strings = new Set<string>();

  function walk(dir: string) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const fullPath = join(dir, entry.name);
      if (SKIP_SOURCE_PATTERNS.some((pattern) => pattern.test(fullPath))) continue;
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if ([".ts", ".tsx"].includes(extname(entry.name))) {
        scanSourceFile(fullPath, strings);
      }
    }
  }

  walk(root);
  return strings;
}

function scanSourceFile(filePath: string, strings: Set<string>) {
  const source = readFileSync(filePath, "utf8");
  scanSourceText(filePath, source, strings);
}

function scanSourceText(filePath: string, source: string, strings: Set<string>) {
  const sourceFile = ts.createSourceFile(
    filePath,
    source,
    ts.ScriptTarget.Latest,
    true,
    filePath.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );

  function visit(node: ts.Node) {
    if (ts.isJsxText(node)) addUiString(strings, node.getText(sourceFile));

    if (ts.isJsxAttribute(node)) {
      const name = node.name.getText(sourceFile);
      const initializer = node.initializer;
      if (TRANSLATABLE_ATTRIBUTES.has(name) && initializer) {
        if (ts.isStringLiteral(initializer)) addUiString(strings, initializer.text);
        if (ts.isJsxExpression(initializer) && initializer.expression && ts.isStringLiteralLike(initializer.expression)) {
          addUiString(strings, initializer.expression.text);
        }
      }
    }

    if (ts.isPropertyAssignment(node)) {
      const name = propertyNameText(node.name);
      const initializer = node.initializer;
      if (TEXT_PROPS.has(name) && ts.isStringLiteralLike(initializer)) addUiString(strings, initializer.text);
      if (TEXT_PROPS.has(name) && ts.isNoSubstitutionTemplateLiteral(initializer)) addUiString(strings, initializer.text);
    }

    if (ts.isStringLiteralLike(node) && isInJsxChildExpression(node)) addUiString(strings, node.text);
    if (ts.isNoSubstitutionTemplateLiteral(node) && isInJsxChildExpression(node)) addUiString(strings, node.text);
    if (ts.isTemplateExpression(node) && isInJsxChildExpression(node)) {
      addUiString(strings, node.head.text);
      for (const span of node.templateSpans) addUiString(strings, span.literal.text);
    }

    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
}

function propertyNameText(name: ts.PropertyName) {
  return ts.isIdentifier(name) || ts.isStringLiteral(name) ? name.text : "";
}

function nearestJsxAttribute(node: ts.Node) {
  let current = node.parent;
  while (current) {
    if (ts.isJsxAttribute(current)) return current;
    if (ts.isJsxElement(current) || ts.isJsxFragment(current)) return undefined;
    current = current.parent;
  }
  return undefined;
}

function isInJsxChildExpression(node: ts.Node) {
  let child = node;
  let current = node.parent;
  while (current) {
    if (ts.isJsxExpression(current)) return !nearestJsxAttribute(current);
    if (ts.isJsxAttribute(current)) return false;
    // Receiver values and non-translation call arguments are inputs to a
    // computation, rather than text returned to React (e.g. .map or .includes).
    if (ts.isPropertyAccessExpression(current) && current.expression === child) return false;
    if (ts.isCallExpression(current) && ts.isIdentifier(current.expression) && current.expression.text === "t"
      && current.arguments[0] === child && (ts.isTemplateExpression(child) || ts.isBinaryExpression(child))) return false;
    if (ts.isCallExpression(current) && current.arguments.some(argument => argument === child)
      && !ts.isArrowFunction(child) && !ts.isFunctionExpression(child)
      && !(ts.isIdentifier(current.expression) && current.expression.text === "t")) return false;
    if (ts.isConditionalExpression(current) && current.condition === child) return false;
    if (ts.isBinaryExpression(current)) {
      const operator = current.operatorToken.kind;
      if ([ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.EqualsEqualsEqualsToken,
        ts.SyntaxKind.ExclamationEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken,
        ts.SyntaxKind.GreaterThanToken, ts.SyntaxKind.GreaterThanEqualsToken,
        ts.SyntaxKind.LessThanToken, ts.SyntaxKind.LessThanEqualsToken].includes(operator)) return false;
      if (operator === ts.SyntaxKind.AmpersandAmpersandToken && current.left === child) return false;
    }
    child = current;
    current = current.parent;
  }
  return false;
}

function addUiString(strings: Set<string>, value: string) {
  const text = normalizeUiString(value);
  if (!text) return;
  strings.add(text);
}

function normalizeUiString(value: string) {
  const text = value
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&rarr;/g, "→")
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();

  if (text.length < 2 || text.length > 260) return "";
  if (!/[A-Za-zÀ-ỹА-Яа-я一-龯ぁ-ゔァ-ヴー々〆〤가-힣]/.test(text)) return "";
  if (/^[\d\s.,:%()[\]{}+\-*/|#@!$&]+$/.test(text)) return "";
  if (/^[/#&?=]/.test(text)) return "";
  if (/^https?:\/\//i.test(text) || text.includes("@")) return "";
  if (/^#[0-9a-f]{3,8}$/i.test(text)) return "";
  if (/^[wh]-\d+\/\d+$/.test(text)) return "";
  if (/rgba?\(|hsl\(|\b(px|rem|fr|vh|vw)\b|calc\(|linear-gradient|shadow|animate-|duration-|ease-|translate|scale|rotate|opacity|fill|stroke|bg-|text-|border-|rounded|absolute|relative|flex|grid|items-|justify-|hover:|dark:|from-|to-|via-/i.test(text)) {
    return "";
  }
  if (/^(className|style|variant|default|button|submit|text|div|span|true|false|null|undefined)$/i.test(text)) {
    return "";
  }
  if (/^([a-z0-9_-]+|[/.?#=&:%-]+)$/i.test(text) && !/[A-Z ]/.test(text)) return "";
  if (/^(GET|POST|PATCH|DELETE|PUT)\s/.test(text)) return "";
  if (text.includes("=>") || text.includes("&&") || text.includes("||") || text.includes("?.")) return "";
  if (text.includes("const ") || text.includes("return ")) return "";
  return text;
}

describe("community pages in Vietnamese", () => {
  it("translates the create form and manage/detail labels", async () => {
    const vi = await loadDictionary("vi");
    expect(vi["Community setup"]).toBe("Thiết lập cộng đồng");
    expect(vi["Public community"]).toBe("Cộng đồng công khai");
    expect(vi["Private community"]).toBe("Cộng đồng riêng tư");
    for (const key of ["Settings and rules", "Leave community", "Sign in to join", "Ban member", "Save settings", "Community name"]) {
      expect(vi[key]).toBeTruthy();
      expect(vi[key]).not.toBe(key);
    }
  });
});
