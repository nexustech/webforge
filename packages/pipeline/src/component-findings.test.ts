import { describe, expect, it } from "vitest";
import { compileComponent } from "./compile-component.js";
import { trialAnswer } from "./testing.js";

/** What a read of `source` finds beyond a refusal, each as `code name@line`. */
function found(source: string): string[] {
  const { status, found: all = [] } = compileComponent(source);
  expect(status, source).toBe("compiled");
  return all.map(({ code, name, line }) => `${code} ${name}@${line}`);
}

/** What's found in a component that draws `markup`, after `before`: its lines are from 1. */
const drawing = (markup: string, before = "") => found(`${before}export default () => ${markup}`);

describe("closing tags (#2166)", () => {
  it("are each for the tag that's open, or named with their line", () => {
    expect(drawing("<div>\n<p>a</p>\n</section>")).toEqual(["tags </section>@3"]);
    // Only the first: the rest are wrong because of it.
    expect(drawing("<div><b>a\n</div></b>")).toEqual(["tags </div>@2"]);
    expect(drawing("<><p>a</p></b>")).toEqual(["tags </b>@1"]);
    expect(drawing("<A.B>a</A.C>", "const A: any = {};\n")).toEqual(["tags </A.C>@2"]);
  });

  it.each([
    "<div title={<b>a</b> as any}><img /><p>a</p><></></div>",
    "<div>{[1].map((n) => <li key={n}>{n > 0 ? <br/> : <i>b</i>}</li>)}</div>",
    "<svg><use xlink:href='#a' /></svg>",
    "<React.Fragment><p data-a='>'>a</p></React.Fragment>",
  ])("have nothing said of them where they're right: %s", (markup) => {
    expect(drawing(markup, 'import * as React from "react";\n')).toEqual([]);
  });
});

describe("a name @webforge/component doesn't have (#2166)", () => {
  it("is named, and one it has isn't", () => {
    const source = `import Webforge, { Link, Modal, Picture as Photo } from "@webforge/component";
export default () => <Webforge><Link /><Modal /><Photo /></Webforge>;`;
    expect(found(source)).toEqual(["no-such-name Webforge@1", "no-such-name Modal@1"]);
  });

  it("isn't one imported for its type alone", () => {
    const source = `import { Link, type PictureValue, RichTextValue } from "@webforge/component";
export default (a: PictureValue, b: RichTextValue) => <Link />;`;
    expect(found(source)).toEqual([]);
  });
});

describe("what reaches the internet or leaves the page (#2166)", () => {
  it.each([
    ["fetch('/a')", "fetch"],
    ["window.fetch('/a')", "fetch"],
    ["globalThis['fetch']('/a')", "fetch"],
    ["new XMLHttpRequest()", "XMLHttpRequest"],
    ["new WebSocket('a')", "WebSocket"],
    ["new EventSource('a')", "EventSource"],
    ["new WebTransport('a')", "WebTransport"],
    ["new RTCPeerConnection()", "RTCPeerConnection"],
    ["navigator.sendBeacon('a')", "sendBeacon"],
    ["new Image()", "new Image"],
    ["new window.Image()", "new Image"],
    ["open('a')", "window.open"],
    ["window.open('a')", "window.open"],
    ["location = 'a' as any", "location"],
    ["window.location = 'a' as any", "location"],
    ["location.href = 'a'", "location"],
    ["document.location.href = 'a'", "location"],
    ["location.assign('a')", "location.assign"],
  ])("%s is named", (code, name) => {
    expect(found(`export default () => {\n${code};\n}`)).toEqual([`network ${name}@2`]);
  });

  it.each([
    "({ location, open }: any) => { open(location.href); location.name = 1 }",
    "({ location: place }: any) => { place = 1 }",
    "(values: any) => { values.location = values.open(1); values.location.assign(2) }",
    "(locations: any[]) => locations.map(({ location, open }) => open + location)",
    "(props: any) => { const fetch = props.fetch; return fetch(props.window.open) }",
    "(document: any) => { document.location.href = 1; document.open() }",
    "() => { function open() {} open(); class Image {} new Image() }",
    "(a: any) => ({ fetch: 1, open: a.fetch, location: a.WebSocket })",
    "() => location.pathname + 'fetch() open()'",
  ])("isn't the code's own name: %s", (code) => {
    expect(found(`export default ${code}`)).toEqual([]);
  });
});

describe("a web address (#2166)", () => {
  it.each([
    ['<a href="https://x.test/a">b</a>', "https://x.test/a"],
    ['<img src="//x.test/a.png" />', "//x.test/a.png"],
    ['<img srcSet="https://x.test/a.png 2x" />', "https://x.test/a.png"],
    ['<video poster="http://x.test/a.png" />', "http://x.test/a.png"],
    ['<p style={{ background: "url(https://x.test/a.png)" }} />', "https://x.test/a.png"],
    ["<p style={{ background: `url('//x.test/a.png')` }} />", "//x.test/a.png"],
    ['<p className="bg-[url(https://x.test/a.png)]" />', "https://x.test/a.png"],
    ['<img src={a ? "https://x.test/a.png" : "b.png"} />', "https://x.test/a.png"],
    ["<img src={`https://x.test/${a}`} />", "https://x.test/"],
    ['<img srcSet="a.png 1x, https://x.test/a.png 2x" />', "https://x.test/a.png"],
  ])("in a tag's own attribute is an error: %s", (markup, address) => {
    expect(drawing(markup, "const a = 1;\n")).toEqual([`address ${address}@2`]);
  });

  it("anywhere else is only a warning, with its line", () => {
    const before = 'const LOGO = "https://x.test/a.png";\n';
    expect(drawing("<img src={LOGO} />", before)).toEqual([
      "address-in-text https://x.test/a.png@1",
    ]);
    expect(drawing('<Card at="https://x.test" />', "const Card: any = 1;\n")).toEqual([
      "address-in-text https://x.test@2",
    ]);
  });

  it.each([
    '<svg xmlns="http://www.w3.org/2000/svg" xmlnsXlink="http://www.w3.org/1999/xlink" />',
    "<p>https://x.test</p>",
    "<p>{'https://x.test'}{`https://x.test`}<b>c</b></p>",
    '<p title="See https://x.test for more" />',
    '<p style={{ color: "red" }}>// a</p>',
    // The start of one, looked for or taken off.
    '<a href={"a".startsWith("http://") ? "#a" : "#b"}>{"a".replace("https://", "")}</a>',
    // What an email says, and a picture or a style with the names of its own XML.
    '<a href="mailto:a@x.test?body=https://x.test">a</a>',
    `<img src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E" />`,
    `<p style={{ background: "url(\\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E\\")" }} />`,
  ])("isn't one that's only read: %s", (markup) => {
    expect(drawing(markup)).toEqual([]);
  });

  it("isn't one a field starts with, which the person changes, in a constant or not", () => {
    const source = `import { defineCustomComponent } from "@webforge/component";
const FIELDS = { site: { kind: "text", label: "Site", help: "https://x.test" } } as const;
export default defineCustomComponent({
  label: "A", place: "element", fields: FIELDS, defaults: { site: "https://x.test" },
  render: () => <p title="https://y.test" />,
});`;
    expect(found(source)).toEqual(["address-in-text https://y.test@5"]);
  });
});

describe("scripts and handlers (#2166)", () => {
  it("are named: a script is an error's code, and a handler never runs", () => {
    expect(drawing('<div>\n<script>{"a()"}</script>\n</div>')).toEqual(["script undefined@2"]);
    expect(drawing("<button\nonClick={() => 1}>a</button>")).toEqual(["handler onClick@2"]);
    // A part of the code's own may be given anything.
    expect(drawing("<Row onPick={() => 1} />", "const Row: any = 1;\n")).toEqual([]);
  });

  it("are found in elements made without JSX, or with a key after what's spread", () => {
    expect(
      found('import { createElement } from "react";\nexport default () => createElement("script")'),
    ).toEqual(["script undefined@2"]);
    expect(drawing('<a {...a} key="1" href="https://x.test" />', "const a = {};\n")).toEqual([
      "address https://x.test@2",
    ]);
  });
});

describe("what's found with a refusal (#2166)", () => {
  it("comes with it, so one try can put both right", () => {
    const answer = compileComponent('import "fs";\nexport default () => fetch("/a")');
    expect(answer).toMatchObject({
      status: "refused",
      refusals: [{ reason: "import", line: 1 }],
      found: [{ code: "network", name: "fetch", line: 2 }],
    });
  });
});

describe("where a definition's parts are (#2166)", () => {
  it("is by path, through constants, lists and items", () => {
    const { places = [] } =
      compileComponent(`import { defineCustomComponent } from "@webforge/component";
const DEFAULTS = {
  rows: [
    { id: "1", caption: "a" },
  ],
};
export default defineCustomComponent({
  label: "A",
  place: "element",
  fields: {
    rows: { kind: "list", label: "R", itemLabel: "I",
      fields: { caption: { label: "C",
        kind: "text" } },
    },
  },
  defaults: DEFAULTS,
  render: () => null,
});`);
    const lines = Object.fromEntries(places.map(({ path, line }) => [path, line]));
    expect(lines).toMatchObject({
      label: 8,
      "fields.rows": 11,
      "fields.rows.fields.caption.kind": 13,
      defaults: 16,
      "defaults.rows": 3,
      "defaults.rows.0.id": 4,
    });
  });

  it("ends, for constants that go round and round", () => {
    const source = `import { defineCustomComponent } from "@webforge/component";
const a: any = { a, b: [a, a, a], c: { a } };
export default defineCustomComponent(a);`;
    expect(compileComponent(source).places?.length).toBeLessThanOrEqual(1_000);
  });
});

describe("components an AI wrote (#3016)", () => {
  it.each([
    "weddings",
    "carousel",
    "tabs",
    "larger-pictures",
    "table",
    "progress",
    "progress-put-right",
    "tabindex",
    "tabindex-put-right",
    "note",
  ])("have nothing wrong in their code: %s", (name) => {
    expect(found(trialAnswer(name))).toEqual([]);
  });
});

describe("an effect, which never runs on the website (#3184)", () => {
  const withEffect = (imports: string, body: string) =>
    `${imports}\nexport default () => {\n${body}\nreturn <p>a</p>; }`;

  it.each([
    ['import { useEffect } from "react";', "useEffect(() => { go(); });", "useEffect"],
    ['import { useEffect as run } from "react";', "run(() => { go(); }, []);", "useEffect"],
    ['import React from "react";', "React.useLayoutEffect(go);", "useLayoutEffect"],
    ['import * as R from "react";', 'R["useInsertionEffect"](() => go());', "useInsertionEffect"],
    ['import React from "react"; const { useEffect: on } = React;', "on(go);", "useEffect"],
    ['import React from "react"; const on = React.useEffect;', "on(go);", "useEffect"],
  ])("is named and has its line: %s", (imports, body, name) => {
    expect(
      found(withEffect(`${imports} const go = () => { document.title = "a"; };`, body)),
    ).toEqual([`effect ${name}@3`]);
  });

  it.each([
    ["one that only tidies up", 'import { useEffect } from "react";', "useEffect(() => () => 1);"],
    ["an empty one", 'import { useEffect } from "react";', "useEffect(() => {}, []);"],
    ["the component's own", "const useEffect = (a: any) => a;", "useEffect(() => { a(); });"],
    ["another hook", 'import { useMemo } from "react";', "useMemo(() => 1, []);"],
  ])("isn't %s", (_, imports, body) => {
    expect(found(withEffect(imports, body))).toEqual([]);
  });

  it("is told apart where it reads the clock, itself or in a function it runs", () => {
    const clockEffects = (body: string) =>
      compileComponent(
        withEffect(
          'import { useEffect } from "react"; const now = () => Date.now(); const tick = () => now();',
          body,
        ),
      ).clockEffects;
    expect(clockEffects("useEffect(() => { tick(); });")).toEqual([3]);
    expect(clockEffects("useEffect(() => { new Date(); });")).toEqual([3]);
    expect(clockEffects("useEffect(() => { new Date(2026, 1); });") ?? []).toEqual([]);
  });
});
