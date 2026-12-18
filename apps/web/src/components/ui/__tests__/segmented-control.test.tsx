// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { SegmentedControl } from "../segmented-control";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Range = "week" | "month" | "year";
const options = [
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
  { value: "year", label: "Year", disabled: true },
] as const;

function Harness() {
  const [value, setValue] = useState<Range>("week");
  return <SegmentedControl aria-label="Time range" value={value} onValueChange={setValue} options={options} />;
}

let container: HTMLDivElement;
let root: Root;
const radios = () => [...container.querySelectorAll<HTMLButtonElement>('[role="radio"]')];

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(<Harness />));
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("SegmentedControl", () => {
  it("exposes a named radio group with a single tab stop on the selected segment", () => {
    expect(container.querySelector('[role="radiogroup"]')?.getAttribute("aria-label")).toBe("Time range");
    expect(radios().map((radio) => radio.getAttribute("aria-checked"))).toEqual(["true", "false", "false"]);
    expect(radios().map((radio) => radio.tabIndex)).toEqual([0, -1, -1]);
  });

  it("selects on click and moves with arrow keys, skipping disabled segments", () => {
    act(() => radios()[1]!.click());
    expect(radios()[1]!.getAttribute("aria-checked")).toBe("true");

    act(() => {
      radios()[1]!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    });
    expect(radios()[0]!.getAttribute("aria-checked")).toBe("true");
    expect(document.activeElement).toBe(radios()[0]);
    expect(radios()[2]!.disabled).toBe(true);
  });

  it("renders the sliding lens behind the selected segment", () => {
    expect(container.querySelector('[data-testid="segmented-lens"]')).not.toBeNull();
  });
});
