import { describe, expect, it } from "vitest";
import { isExternalUrl } from "./external-url.js";
import { oneLine, oneLineAsSpelt } from "./one-line.js";

describe("oneLine (#2166)", () => {
  it("makes what someone else wrote one line, with nothing hidden or turned round", () => {
    expect(oneLine(" a\r\n\tb\u2028c\u0000 ", 80)).toBe("a b c");
    expect(oneLine("safe\u202Egnp.exe\u200B", 80)).toBe("safe gnp.exe");
  });

  it("cuts it to length, never through a character", () => {
    expect(oneLine("x".repeat(200), 80)).toHaveLength(80);
    expect(oneLine("ab😀", 3)).toBe("ab");
    expect(oneLine("ab cd", 3)).toBe("ab");
  });
});

describe("oneLineAsSpelt (#3147)", () => {
  it("keeps a joiner that's part of the text, which oneLine takes out", () => {
    expect(oneLineAsSpelt("نان\u200Cوایی 👩\u200D🍳", 80)).toBe("نان\u200Cوایی 👩\u200D🍳");
    expect(oneLine("نان\u200Cوایی 👩\u200D🍳", 80)).toBe("نان وایی 👩 🍳");
  });

  it("takes out everything else unseen, as oneLine does", () => {
    expect(oneLineAsSpelt(" a\r\n\tb\u2028c\u0000 safe\u202Egnp.exe\u200B", 80)).toBe(
      "a b c safe gnp.exe",
    );
    expect(oneLineAsSpelt("a\u200D\u200Db 2\u200D4 \u2066a\u200D", 80)).toBe("a b 2 4 a");
  });

  it("leaves no joiner where the text was cut", () => {
    expect(oneLineAsSpelt("a👩\u200D🍳", 4)).toBe("a👩");
    expect(oneLineAsSpelt("a👩\u200D🍳", 5)).toBe("a👩");
    expect(oneLineAsSpelt("a👩\u200D🍳", 6)).toBe("a👩\u200D🍳");
  });
});

describe("isExternalUrl", () => {
  it("knows an address on another website from one of the site's own", () => {
    const urls = [
      "https://x.test",
      " HTTP://x.test/a",
      "//x.test",
      "/about.html",
      "about",
      "mailto:a@x.test",
    ];
    expect(urls.map(isExternalUrl)).toEqual([true, true, true, false, false, false]);
  });
});
