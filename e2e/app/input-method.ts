import type { Page } from "@playwright/test";

/**
 * An input method typing into what has the focus in `page`, as Japanese input does: `key` is the
 * key that starts it, which reports "Process" (229), or the one named, pressed as it composes;
 * `compose` shows the words so far, and `commit` ends with the ones chosen.
 */
export async function inputMethod(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  const process = { key: "Process", code: "KeyN" };
  return {
    key: async (name?: "Backspace") => {
      await cdp.send("Input.dispatchKeyEvent", {
        type: "rawKeyDown",
        ...(name === undefined ? process : { key: name, code: name }),
        windowsVirtualKeyCode: 229,
      });
    },
    compose: async (words: string) => {
      await cdp.send("Input.imeSetComposition", {
        text: words,
        selectionStart: words.length,
        selectionEnd: words.length,
      });
    },
    commit: async (words: string) => {
      await cdp.send("Input.insertText", { text: words });
      await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", ...process });
    },
  };
}
