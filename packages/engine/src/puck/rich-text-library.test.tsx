// @vitest-environment happy-dom

import { t } from "@webforge/i18n";
import type { ComponentLibrary } from "@webforge/site-components";
import { afterEach, expect, it } from "vitest";
import { closeCanvas, TEXT, textsCanvas, textsPage } from "./rich-text-canvas.test-helper.js";
import { settle } from "./settle.test-helper.js";

const TEXTS = { t: "<p>Tell visitors what you do.</p>" };

afterEach(closeCanvas);

it("sends the text being typed, and keeps the person typing, as it draws with another list of components (#2158)", async () => {
  const { made, box, edit, type, edits } = await textsCanvas(TEXTS);
  await edit("t");
  const { element } = box("t");

  // A keystroke Puck still holds back, then another list of components.
  await type("t", " Indeed.");
  made.setLibrary({ components: { Text: { ...TEXT } } });
  await settle(50);

  // Every element is drawn anew, the editor too: what was typed has reached the document, and the
  // person types on in the new editor, never into nothing.
  const typed = edits.filter((each) => JSON.stringify(each.page).includes("Indeed."));
  expect(typed.length).toBeGreaterThan(0);
  const now = box("t").element;
  expect(now === element).toBe(false);
  expect(document.activeElement === now).toBe(true);
});

it("draws a page that comes with another list of components, while text is held, never as a stand-in (C1)", async () => {
  const { made, host, edit, type } = await textsCanvas(TEXTS);
  await edit("t");

  // Every text the canvas shows from here on: never Puck's stand-in for an unknown component.
  const shown: string[] = [];
  const observer = new MutationObserver(() => shown.push(host.textContent ?? ""));
  observer.observe(host, { childList: true, subtree: true, characterData: true });

  // A keystroke Puck still holds back, then a list with a Badge and a page that has one. The page
  // is Puck's at once; the list follows as soon as the held text is sent, before React draws.
  await type("t", " Indeed.");
  const badge = {
    label: "Badge",
    fields: {},
    defaults: {},
    render: () => <span className="t-badge">New badge</span>,
  } satisfies ComponentLibrary["components"][string];
  const page = textsPage(TEXTS);
  made.setLibrary({ components: { Text: TEXT, Badge: badge } });
  made.applyChange({
    page: { ...page, content: [...page.content, { type: "Badge", props: { id: "b" } }] },
  });
  await settle(50);
  observer.disconnect();

  expect(host.querySelector(".t-badge")?.textContent).toBe("New badge");
  expect(shown.filter((text) => text.includes(t("puck.canvas.unknownElement")))).toEqual([]);
});

it("sends nothing as another list of components draws its rich texts anew, but the text held, once", async () => {
  const { made, edit, type, edits } = await textsCanvas({
    t0: "<p>One.</p>",
    t1: "<p>Two.</p>",
    t2: "<p>Three.</p>",
  });
  await edit("t1");
  edits.length = 0;

  // A keystroke Puck still holds back, then another list: every editor mounts anew.
  await type("t1", " Indeed");
  made.setLibrary({ components: { Text: { ...TEXT } } });
  await settle(100);

  // Tiptap's `setEditable` sends an "update" as each editor mounts unless told not to (our Puck
  // patch, ADR 0007 item 14): each would send its text as a change, after any page sent with the
  // list.
  const bodies = edits.flatMap((each) => (each.page?.content ?? []).map((node) => node.props.body));
  expect(edits).toHaveLength(1);
  expect(bodies).toContain("<p>Two. Indeed</p>");
});
