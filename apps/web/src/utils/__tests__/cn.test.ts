import { expect, it } from "vitest";
import { cn } from "@/utils/cn";
it("lets callers override LumiGlass radius, shadow and motion tokens", () => {
  expect(cn("rounded-pill", "rounded-md")).toBe("rounded-md");
  expect(cn("shadow-glass", "shadow-none")).toBe("shadow-none");
  expect(cn("duration-base", "duration-200")).toBe("duration-200");
  expect(cn("ease-spring", "ease-out")).toBe("ease-out");
  expect(cn("text-sm", "text-white")).toBe("text-sm text-white");
});
