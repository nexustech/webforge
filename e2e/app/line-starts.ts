import type { Locator } from "@playwright/test";

/** Which letter each line of `text` starts with. */
export const lineStarts = (text: Locator) =>
  text.evaluate((element) => {
    const range = element.ownerDocument.createRange();
    const walker = element.ownerDocument.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const starts: number[] = [];
    let line = Number.NEGATIVE_INFINITY;
    let count = 0;
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      for (let at = 0; at < (node.textContent ?? "").length; at += 1, count += 1) {
        range.setStart(node, at);
        range.setEnd(node, at + 1);
        const { top, width } = range.getBoundingClientRect();
        if (width === 0) continue;
        if (top > line + 5) starts.push(count);
        line = Math.max(line, top);
      }
    }
    return starts;
  });
