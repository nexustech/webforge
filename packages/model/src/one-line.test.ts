import { describe, expect, it } from "vitest";
import { isExternalUrl } from "./external-url.js";
import { oneLine } from "./one-line.js";

describe("oneLine (#2166)", () => {
  it("makes what someone else wrote one line, with nothing hidden or turned round", () => {
    expect(oneLine(" a\r\n\tb\u2028c\u0000 ", 80)).toBe("a b c");
    expect(oneLine("safe\u202Egnp.exe\u200B", 80)).toBe("safe gnp.exe");
  });

  it("keeps a joiner that's spelling, and never one that could pass a name off as another", () => {
    expect(oneLine("نان\u200Cوایی", 80)).toBe("نان\u200Cوایی");
    expect(oneLine("क्\u200Dष", 80)).toBe("क्\u200Dष");
    expect(oneLine("Ro\u200Csa", 80)).toBe("Ro sa");
    expect(oneLine("نان\u200C", 80)).toBe("نان");
    expect(oneLine("نان\u202Eوایی", 80)).toBe("نان وایی");
  });

  it("cuts it to length, never through a character", () => {
    expect(oneLine("x".repeat(200), 80)).toHaveLength(80);
    expect(oneLine("ab😀", 3)).toBe("ab");
    expect(oneLine("ab cd", 3)).toBe("ab");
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
