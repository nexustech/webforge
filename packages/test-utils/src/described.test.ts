// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { describedText } from "./described.js";

afterEach(() => {
  document.body.innerHTML = "";
});

describe("describedText", () => {
  it("joins the text of each element aria-describedby names, then aria-description", () => {
    document.body.innerHTML = `
      <span id="a"> First. </span><span id="b">Second.</span><span id="empty"></span>
      <button aria-describedby="a missing empty b" aria-description="Third.">Go</button>`;
    expect(describedText(document.querySelector("button") as Element)).toBe(
      "First. Second. Third.",
    );
  });

  it("is empty with neither", () => {
    document.body.innerHTML = `<button aria-description="  ">Go</button>`;
    expect(describedText(document.querySelector("button") as Element)).toBe("");
  });
});
