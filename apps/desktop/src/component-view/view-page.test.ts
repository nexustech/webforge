import { compileComponent } from "@webforge/pipeline/compile-component";
import { describe, expect, it } from "vitest";
import { VIEW_ANSWER_MAX, type ViewAnswer } from "../shared/component-view-protocol.js";
import { startView } from "./view-page.js";

/** Compiled as main has it compiled; `any` source that isn't one is given as it is. */
function codeOf(source: string): string {
  const compiled = compileComponent(source);
  if (compiled.status !== "compiled") throw new Error(JSON.stringify(compiled.refusals));
  return compiled.code;
}

/** A window as the page uses it, and main at the other end of its `fetch`. */
function page(modules: Readonly<Record<string, string>>) {
  const answers: ViewAnswer[] = [];
  const waiting: ((response: Response) => void)[] = [];
  let onAnswer: () => void = () => undefined;
  const scope: Record<string, unknown> = {
    JSON: { ...JSON, parse: JSON.parse, stringify: JSON.stringify },
    Reflect,
    TextEncoder,
    Response: class extends Response {},
    Blob: class {},
    Navigator: class {
      sendBeacon() {}
    },
    fetch: async (path: string, init?: { body: Uint8Array }) => {
      if (path === "/next") return new Promise<Response>((resolve) => waiting.push(resolve));
      answers.push(JSON.parse(new TextDecoder().decode(init?.body)));
      onAnswer();
      return new Response(null, { status: 204 });
    },
    document: {
      createElement: () => ({}),
      head: {
        append: (script: { src: string; onload(): void; onerror(): void }) => {
          const code = modules[script.src.slice("/c/".length, -".js".length)];
          if (code === undefined) return script.onerror();
          const loader = scope.__webforgeComponent as (body: unknown) => void;
          loader(new Function("module", "exports", "require", code));
          script.onload();
        },
      },
    },
  };
  startView(scope as unknown as Window & typeof globalThis);
  let jobs = 0;
  const draw = async (module: string, values: Readonly<Record<string, unknown>> = {}) => {
    await expect.poll(() => waiting.length).toBe(1);
    const answered = new Promise<void>((resolve) => {
      onAnswer = resolve;
    });
    jobs += 1;
    waiting.shift()?.(new Response(JSON.stringify({ id: String(jobs), module, values })));
    await answered;
    return answers.at(-1);
  };
  return { draw, scope };
}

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
});
