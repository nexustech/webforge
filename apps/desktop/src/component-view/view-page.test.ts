import { describe, expect, it } from "vitest";
import {
  VIEW_ANSWER_MAX,
  VIEW_ERROR_MAX,
  VIEW_MISSING_MAX,
  VIEW_NAME_MAX,
} from "../shared/component-view-protocol.js";
import { codeOf, page } from "./view-page.test-helper.js";

const define = (render: string, before = "") => `
import { useId } from "react";
import { defineCustomComponent, Link, Picture, RichText } from "@webforge/component";
${before}
export default defineCustomComponent({
  label: "Card", place: "section",
  fields: {
    title: { kind: "text", label: "Title" }, blurb: { kind: "richtext", label: "Blurb" },
    photo: { kind: "media", label: "Photo" }, more: { kind: "link", label: "More" },
  },
  defaults: { title: "", blurb: "" },
  render: ({ title, blurb, photo, more }) => ${render},
});`;

describe("the hidden view's page (6.23)", () => {
  it("draws a component to HTML, hooks and its places too, and says what it is", async () => {
    const card = codeOf(
      define(
        "<h2 id={useId()}>{title}<RichText value={blurb} /><Picture value={photo} /><Link value={more}>Go</Link></h2>",
      ),
    );
    const { draw } = page({ card });
    expect(await draw("card", { title: "A < B", blurb: true, photo: true, more: true })).toEqual({
      status: "drawn",
      html: expect.stringMatching(
        /^<h2 id="[^"]+">A &lt; B<div data-wf-field="blurb" class="[^"]+"><\/div><img data-wf-field="photo"\/><a data-wf-field="more">Go<\/a><\/h2>$/,
      ),
      descriptor: expect.objectContaining({ label: "Card", place: "section" }),
    });
    expect(await draw("card", { title: "C", blurb: false })).toMatchObject({ status: "drawn" });
  });

  it("says why there's no drawing, and nothing of the error", async () => {
    const { draw } = page({
      throws: codeOf(define("{ throw new Error(title); }")),
      node: `require("node:fs");`,
      other: "exports.default = () => null;",
      knot: `const own = {}; own.own = own;
        exports.default = require("@webforge/component").defineCustomComponent({ own, fields: {}, render: () => "" });`,
      long: codeOf(define(`"x".repeat(${VIEW_ANSWER_MAX})`)),
    });
    const failed = (reason: string) => ({ status: "failed", reason });
    expect(await draw("throws", { title: "secret", blurb: "" })).toEqual(failed("threw"));
    expect(await draw("missing")).toEqual(failed("load"));
    expect(await draw("node")).toEqual(failed("load"));
    expect(await draw("other")).toEqual(failed("not-a-component"));
    expect(await draw("knot")).toEqual(failed("not-a-component"));
    expect(await draw("long", { title: "", blurb: "" })).toEqual(failed("too-large"));
  });

  it("has taken what sends and makes blobs off the page, and works without what's left", async () => {
    const breaks = `for (const name of ["fetch", "Blob", "JSON", "Response", "TextEncoder"]) scope[name] = undefined;`;
    const { draw, scope } = page({ card: codeOf(define("<p>{title}</p>")) });
    expect(scope).not.toHaveProperty("fetch");
    expect(scope).not.toHaveProperty("Blob");
    expect((scope.Navigator as { prototype: object }).prototype).not.toHaveProperty("sendBeacon");
    new Function("scope", breaks)(scope);
    expect(await draw("card", { title: "Hi", blurb: "" })).toMatchObject({ html: "<p>Hi</p>" });
  });

  it("names what the code uses that isn't there, as it's tried for its check (#2166)", async () => {
    const { tryOut, draw } = page({
      card: codeOf(
        define(
          "<p>{title}{(more as any).nope}<Picture value={photo} {...{ alt: 1, title: undefined }} /></p>",
        ),
      ),
      odd: codeOf(define("<Link {...({} as any)}>{title}</Link>")),
      fine: codeOf(define("<p>{Object.keys({ title }).length}{JSON.stringify(title)}</p>")),
    });
    expect(await tryOut("card", { title: "Hi", photo: true, more: true, blurb: false })).toEqual({
      status: "tried",
      html: expect.stringContaining("Hi"),
      missing: [{ what: "option", name: "alt", of: "Picture" }],
    });
    expect(await tryOut("odd", { title: "Hi" })).toMatchObject({
      missing: expect.arrayContaining([{ what: "needed", name: "value", of: "Link" }]),
    });
    expect(
      await tryOut("fine", { title: "Hi", blurb: false, photo: false, more: false }),
    ).toMatchObject({ missing: [] });
    // The canvas's own drawing says nothing of it.
    expect(await draw("fine", { title: "Hi" })).not.toHaveProperty("missing");
  });

  it("watches a list's items too, and no name that isn't the code's own (#2166)", async () => {
    const rows = [{ id: "1", name: "Ann" }];
    const drawn = (render: string) =>
      codeOf(define(render).replace("title, blurb, photo, more }", "rows, ...rest }: any"));
    const { tryOut } = page({
      item: drawn("<p>{rows[0].name}{rows[0].nmae}</p>"),
      asked: drawn("<p>{JSON.stringify(rows[0])}{JSON.stringify(rest)}</p>"),
      many: drawn('<p>{Array.from({ length: 30 }, (_, n) => rows[0]["a" + n])}</p>'),
      long: drawn(`<p>{rows[0]["a".repeat(${VIEW_NAME_MAX + 1})]}</p>`),
    });
    expect(await tryOut("item", { rows })).toMatchObject({
      missing: [{ what: "field", name: "nmae", of: "rows" }],
    });
    expect(await tryOut("asked", { rows })).toMatchObject({ status: "tried", missing: [] });
    expect(await tryOut("many", { rows })).toMatchObject({
      missing: { length: VIEW_MISSING_MAX },
    });
    expect(await tryOut("long", { rows })).toMatchObject({
      missing: [{ name: "a".repeat(VIEW_NAME_MAX) }],
    });
  });

  it.each([
    "new Date().getTime()",
    "Date()",
    "Date(2026 as any)",
    "Date.now()",
    "[0].map(Date.now).length",
    "new (class extends Date {})().getTime()",
    "new Intl.DateTimeFormat('en').format()",
    "new Intl.DateTimeFormat('en').format(undefined)",
    "new Intl.DateTimeFormat('en').formatToParts().length",
  ])("notes the line that asks for the date or the time: %s (#3137)", async (asks) => {
    const { tryOut } = page({ card: codeOf(define(`<p>\n{${asks}}</p>`)) });
    // Its own thirteenth: `asFunction` adds two.
    expect(await tryOut("card")).toMatchObject({ status: "tried", clock: [15] });
  });

  it("notes nothing for a date that's given, which stays what it was (#3137)", async () => {
    const { tryOut } = page({
      card: codeOf(
        define(`<p>{[
          new Date(title).getUTCFullYear(), new Date(2026, 0, 1).getMonth(), String(new Date(undefined as any)),
          new Date(0) instanceof Date, new Date(0).constructor === Date, Date.UTC(2026, 0), Date.parse(title), Date.length,
          new Intl.DateTimeFormat("en", { year: "numeric", timeZone: "UTC" }).format(new Date(title)),
          new Intl.DateTimeFormat("en", { year: "numeric", timeZone: "UTC" }).formatToParts(0)[0]?.value,
          new Intl.NumberFormat("en").format(1),
        ].join(" ")}</p>`),
      ),
    });
    expect(
      await tryOut("card", { title: "2026-06-01", blurb: false, photo: false, more: false }),
    ).toEqual({
      status: "tried",
      html: `<p>2026 0 Invalid Date true true ${Date.UTC(2026, 0)} ${Date.parse("2026-06-01")} 7 2026 1970 1</p>`,
      missing: [],
    });
  });

  it("notes a clock read as the file loads, and each line of a later draw (#3137)", async () => {
    const card = codeOf(
      define(
        "<p>{year}{title === '' ? Date.now() : title}</p>",
        "const year = new Date().getFullYear();",
      ),
    );
    const { read, tryOut } = page({ card });
    // The read is what loads it.
    await read("card");
    expect(await tryOut("card", { title: "Hi" })).toMatchObject({ clock: [6] });
    expect(await tryOut("card", { title: "" })).toMatchObject({ clock: [6, 14] });
  });

  it("notes the clock of a draw that threw, too (#3137)", async () => {
    const card = codeOf(define("<p>{Date.now()}{(title as any).no.such}</p>"));
    expect(await page({ card }).tryOut("card", { title: "Hi" })).toMatchObject({
      status: "untried",
      reason: "threw",
      clock: [14],
    });
  });

  it("watches the clock only for a check: a view that draws keeps the page's own (#3137)", async () => {
    const drawn = page({ card: codeOf(define("<p>{Date.now()}</p>")) });
    const { Date: own } = drawn.scope;
    await drawn.draw("card");
    expect(drawn.scope.Date).toBe(own);
    await drawn.tryOut("card");
    expect(drawn.scope.Date).not.toBe(own);
  });

  it("says where a try threw, with the error (#2166)", async () => {
    const { tryOut } = page({ card: codeOf(define("{ throw new Error('no'); }")) });
    expect(await tryOut("card", {})).toMatchObject({
      status: "untried",
      reason: "threw",
      details: "no",
    });
  });

  it("reads what a component says of itself and draws nothing, for its check (#2166)", async () => {
    const { read, draw } = page({ card: codeOf(define("{ throw new Error('drawn'); }")) });
    expect(await read("card")).toEqual({
      status: "read",
      descriptor: expect.objectContaining({ label: "Card", place: "section" }),
    });
    expect(await draw("card")).toEqual({ status: "failed", reason: "threw" });
  });

  it("says why there's nothing to read, with the error its code threw and its line", async () => {
    const { read } = page({
      throws: codeOf(define("null", "const rows: any = null;\nrows.map(String);")),
      long: codeOf(define("null", `throw new Error("x".repeat(9_000));`)),
      odd: codeOf(define("null", "throw { get message() { throw 1; } };")),
      text: codeOf(define("null", 'throw "stop";')),
      other: "exports.default = () => null;",
      knot: `const own = {}; own.own = own;
        exports.default = require("@webforge/component").defineCustomComponent({ own, fields: {}, render: () => "" });`,
      big: `exports.default = require("@webforge/component").defineCustomComponent({ own: "x".repeat(${VIEW_ANSWER_MAX}), fields: {}, render: () => "" });`,
    });
    const unread = (reason: string) => ({ status: "unread", reason });
    expect(await read("throws")).toEqual({
      ...unread("threw"),
      details: expect.stringContaining("reading 'map'"),
      // Its own fifth: `asFunction` adds two.
      line: 7,
    });
    const long = await read("long");
    expect(long).toMatchObject({ ...unread("threw"), details: "x".repeat(VIEW_ERROR_MAX) });
    expect(await read("odd")).toEqual(unread("threw"));
    expect(await read("text")).toEqual({ ...unread("threw"), details: "stop" });
    expect(await read("missing")).toEqual(unread("load"));
    expect(await read("other")).toEqual(unread("not-a-component"));
    expect(await read("knot")).toEqual(unread("not-json"));
    expect(await read("big")).toEqual(unread("too-large"));
  });
});
