import { hiddenWindows } from "./hidden-windows.js";
import { checkOwn, DESCRIPTOR, drawOwn, ownComponent, trustSources } from "./own-components.js";
import { expect, test } from "./test.js";

// The check of a component before it's added to a site (C8, #2166), in the real compiler and a real
// hidden view. What each mistake is told as is `component-check.test.ts`'s.

const CARD = ownComponent("return <h2 id={useId()}>{title}<RichText value={blurb} /></h2>;");

test("passes a component nobody has confirmed, which still isn't drawn until it is", async ({
  app,
  page,
}, info) => {
  const began = performance.now();
  expect(await checkOwn(page, CARD)).toEqual({
    status: "passed",
    draft: { source: CARD, contract: 1, descriptor: DESCRIPTOR },
    warnings: [],
  });
  info.annotations.push({
    type: "First check, with the compiler's and the view's starts",
    description: `${Math.round(performance.now() - began)} ms`,
  });
  // Its view went with the check, and passing is no trust.
  expect(await hiddenWindows(app, "webforge-component:")).toEqual([]);
  expect(await drawOwn(page, CARD)).toEqual({ status: "untrusted" });
});

test("says what's wrong, and where, whether the code is read or run", async ({ page }) => {
  expect(await checkOwn(page, `import "fs";\n${CARD}\nfetch("/a");`)).toEqual({
    status: "refused",
    problems: [
      { code: "import", name: "fs", line: 1 },
      { code: "network", name: "fetch", line: 13 },
    ],
  });
  const throws = ownComponent("return title;", 'throw new Error("No rows");');
  expect(await checkOwn(page, throws)).toEqual({
    status: "refused",
    problems: [{ code: "threw", details: "No rows", line: 6 }],
  });
});

test("draws it with other values too, and reads what it drew", async ({ page }) => {
  // Fails only once a picture is chosen.
  const later = ownComponent('if (photo) throw new Error("No picture"); return <p>{title}</p>;');
  expect(await checkOwn(page, later)).toMatchObject({
    status: "refused",
    problems: [{ code: "threw", details: "No picture", when: "turned" }],
  });
  const loose = ownComponent("return <div><li>{title}</li></div>;");
  expect(await checkOwn(page, loose)).toEqual({
    status: "refused",
    problems: [{ code: "loose-list-item" }],
  });
  const loses = ownComponent(
    'return <div className="modal p-4">{title}<progress /><Picture value={photo} {...{ alt: "" }} /></div>;',
  );
  expect(await checkOwn(page, loses)).toMatchObject({
    status: "passed",
    warnings: [
      // All on one line, so in the order they're found.
      { code: "no-such-option", field: "Picture", name: "alt" },
      { code: "class-page", name: "modal" },
      { code: "taken-out", name: "<progress>" },
    ],
  });
});

test("warns of a component that asks for the date or the time, and of no other's dates", async ({
  page,
}) => {
  // Every way there is, in the window's own, as a page's sign of its opening hours has them.
  const sign = ownComponent(
    `
    const today = new Intl.DateTimeFormat("en-GB", { weekday: "long" });
    try { today.formatToParts(new Date()); } catch {}
    return <p>{made}{title}{today.format()}
      {Date.now()}
      {today.formatToParts().length}
      {Date()}</p>;`,
    "const made = Temporal.Now.plainDateISO().year;",
  );
  expect(await checkOwn(page, sign)).toMatchObject({
    status: "passed",
    warnings: [{ code: "clock", line: 6, alsoOn: [11, 12, 13, 14, 15] }],
  });
  const dated = ownComponent(
    'return <p>{title}{new Date("2026-06-01").getFullYear()}{new Intl.DateTimeFormat("en").format(new Date(0))}{Temporal.PlainDate.from("2026-06-01").year}</p>;',
  );
  expect(await checkOwn(page, dated)).toMatchObject({ status: "passed", warnings: [] });
});

test("reads the longest there can be, with the most classes, in good time", async ({
  page,
}, info) => {
  const longest = ownComponent(`return <div>{title}
    {Array.from({ length: 390 }, (_, n) => <div key={n} className={"hover:md:p-[" + (n + (photo ? 1000 : 0)) + "px]"}><i>a</i></div>)}
    {Array.from({ length: 4500 }, (_, n) => <b key={n}><i>a</i></b>)}</div>;`);
  await checkOwn(page, CARD);
  const began = performance.now();
  expect(await checkOwn(page, longest)).toMatchObject({ status: "passed", warnings: [] });
  info.annotations.push({
    type: "The longest read, drawn three times",
    description: `${Math.round(performance.now() - began)} ms`,
  });
});

test("ends one that hangs, while the site's own components are still drawn", async ({ page }) => {
  await trustSources(page, [CARD]);
  let ended = false;
  const hung = checkOwn(page, ownComponent("return title;", "while (true);")).finally(() => {
    ended = true;
  });

  // Each a new drawing, not one that's kept.
  for (const title of ["One", "Two", "Three"]) {
    expect(await drawOwn(page, CARD, { title })).toMatchObject({ status: "drawn" });
  }
  expect(ended).toBe(false);

  expect(await hung).toEqual({ status: "refused", problems: [{ code: "timeout" }] });
  // One that hangs as it's drawn, and only with other values.
  const later = ownComponent("while (photo); return <p>{title}</p>;");
  expect(await checkOwn(page, later)).toEqual({
    status: "refused",
    problems: [{ code: "timeout", when: "turned" }],
  });
  expect(await checkOwn(page, CARD)).toMatchObject({ status: "passed" });
});
