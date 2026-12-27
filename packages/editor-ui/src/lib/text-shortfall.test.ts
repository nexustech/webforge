// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { textShortfall } from "./text-shortfall.js";

/** An element drawn `width` px wide with `content` px in it. */
function sized(className: string, width: number, content: number): HTMLElement {
  const element = document.createElement("span");
  element.className = className;
  Object.defineProperty(element, "clientWidth", { value: width });
  Object.defineProperty(element, "scrollWidth", { value: content });
  return element;
}

describe("textShortfall (#2514)", () => {
  it("reads the text's own element, as the button round it measures the same cut or whole", () => {
    const button = sized("", 140, 140);
    button.append(sized("truncate", 80, 113));
    expect(textShortfall(button)).toBe(33);
  });

  it("is 0 for text that shows whole, and an element's own when it's the one cut", () => {
    const button = sized("", 140, 140);
    button.append(sized("truncate", 80, 80));
    expect(textShortfall(button)).toBe(0);
    expect(textShortfall(sized("", 100, 104))).toBe(4);
  });
});
