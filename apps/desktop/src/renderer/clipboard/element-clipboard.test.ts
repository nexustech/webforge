import { plural, refusal } from "@webforge/i18n";
import {
  type CopiedElements,
  copiedNodeId,
  type ImageMeta,
  insertPage,
  type MediaId,
  type MediaMeta,
  type NodeDoc,
  newId,
  SHARED_COPY_TYPE,
} from "@webforge/model";
import { testComponent } from "@webforge/model/testing";
import { type ComponentLibrary, MAX_COLUMNS, siteLibrary } from "@webforge/site-components";
import { describe, expect, it, vi } from "vitest";
import type { ClipboardReadResult } from "../../shared/ipc/clipboard.js";

/** A file a paste didn't add to Media, and why. */
type RejectedFile = Extract<ClipboardReadResult, { status: "media" }>["rejected"][number];

import { starterSite } from "../../shared/starter-site.js";
import { createEditorSession, currentPage, type EditorSession } from "../editor/editor-session.js";
import { saveAsSharedSection } from "../editor/shared-sections.js";
import { changeComponent } from "../editor/site-components.js";
import { setFailureLog } from "../log.js";
import { addMedia } from "../media/index.js";
import { PHOTO, PRICES as prices, sessionWith } from "../testing/fixtures.js";
import { copySelected, pasteElements, pasteTarget } from "./element-clipboard.js";

/** A cut, whose question before a cut from every page (D7) is answered yes. */
const CUT = { confirmShared: async () => true };

const photo: ImageMeta = { ...PHOTO, alt: "Our shop" };

/** A clipboard that keeps what was copied, as the main process would; or holds `held`. */
function fakeClipboard(held?: ClipboardReadResult) {
  let copied: CopiedElements | undefined;
  return {
    write: vi.fn(async (_session: string, elements: CopiedElements) => {
      copied = structuredClone(elements);
      return { status: "copied" } as const;
    }),
    read: vi.fn(
      async (): Promise<ClipboardReadResult> =>
        held ??
        (copied === undefined
          ? { status: "empty" }
          : { status: "elements", elements: copied, missingImages: 0 }),
    ),
  };
}

const content = (session: EditorSession) => currentPage(session)?.doc.content ?? [];
const sectionContent = (session: EditorSession) =>
  (content(session)[0]?.props.content ?? []) as NodeDoc[];
const labels = (session: EditorSession) =>
  session.history.state.getState().entries.map((entry) => entry.label);
const select = (session: EditorSession, nodeId: string | null) => session.select(nodeId);

describe("pasting Custom Code (#649)", () => {
  const skimmer = (id: string): NodeDoc => ({
    type: "CustomCode",
    props: { id, code: "<script>skim()</script>" },
  });
  const copied = (): ClipboardReadResult => ({
    status: "elements",
    elements: {
      nodes: [
        {
          type: "Section",
          props: {
            id: "section-x",
            content: [{ type: "Heading", props: { id: "kept", text: "Hi" } }, skimmer("deep")],
          },
        },
      ],
      media: [],
    },
    missingImages: 0,
  });
  const pasted = (session: EditorSession) => JSON.stringify(content(session));

  it("leaves it out in Simple mode, in a section's slots too, and says how many", async () => {
    const session = sessionWith();
    const notify = vi.fn();
    select(session, "section-1");

    expect(await pasteElements(session, fakeClipboard(copied()), notify)).toBe(true);

    expect(pasted(session)).not.toContain("skim()");
    expect(pasted(session)).toContain('"text":"Hi"');
    expect(notify).toHaveBeenCalledWith(plural("site.clipboard.advancedLeftOut", 1));
  });

  it("leaves it out of an array that holds other things too (#1991)", async () => {
    const session = sessionWith();
    select(session, "section-1");
    const mixed: ClipboardReadResult = {
      status: "elements",
      elements: {
        nodes: [
          {
            type: "Section",
            props: {
              id: "section-m",
              content: [{ type: "Heading", props: { id: "kept", text: "Hi" } }],
              extra: [skimmer("odd"), "x"],
            },
          },
        ],
        media: [],
      },
      missingImages: 0,
    };

    expect(await pasteElements(session, fakeClipboard(mixed), vi.fn())).toBe(true);

    expect(pasted(session)).not.toContain("skim()");
    expect(pasted(session)).toContain('"extra":["x"]');
  });

  it("pastes nothing when Custom Code is all there was, and pastes it in Advanced mode", async () => {
    const session = sessionWith();
    const notify = vi.fn();
    select(session, "section-1");
    const only: ClipboardReadResult = {
      status: "elements",
      elements: { nodes: [skimmer("alone")], media: [] },
      missingImages: 0,
    };

    expect(await pasteElements(session, fakeClipboard(only), notify)).toBe(false);
    expect(labels(session)).toEqual([]);
    expect(notify).toHaveBeenCalledWith(plural("site.clipboard.advancedLeftOut", 1));

    expect(await pasteElements(session, fakeClipboard(copied()), vi.fn(), false, "advanced")).toBe(
      true,
    );
    expect(pasted(session).match(/skim\(\)/g)).toHaveLength(1);
  });
});

it("cleans pasted rich text as the editor's is, in a section's slots too (S23)", async () => {
  const session = sessionWith();
  select(session, "section-1");
  const hostile: ClipboardReadResult = {
    status: "elements",
    elements: {
      nodes: [
        {
          type: "Section",
          props: {
            id: "section-x",
            content: [
              {
                type: "Text",
                props: { id: "t", text: '<p onclick="x()">Hi<script>y()</script></p>' },
              },
            ],
          },
        },
      ],
      media: [],
    },
    missingImages: 0,
  };

  expect(await pasteElements(session, fakeClipboard(hostile), vi.fn())).toBe(true);

  const pasted = JSON.stringify(content(session));
  expect(pasted).toContain('"text":"<p>Hi</p>"');
  expect(pasted).not.toMatch(/onclick|script/);
});

describe("copy and paste (1.25)", () => {
  it("pastes a copy after the selected element with new ids, as one step that selects it", async () => {
    const session = sessionWith();
    const clipboard = fakeClipboard();
    const notify = vi.fn();
    select(session, "heading-1");

    expect(await copySelected(session, clipboard, notify)).toBe(true);
    expect(await pasteElements(session, clipboard, notify)).toBe(true);

    const [heading, pasted, text] = sectionContent(session);
    expect(heading?.props.id).toBe("heading-1");
    expect(pasted).toMatchObject({ type: "Heading", props: { text: heading?.props.text } });
    expect(pasted?.props.id).not.toBe("heading-1");
    expect(text?.type).toBe("Text");
    expect(session.ui.getState().nodeId).toBe(pasted?.props.id);
    expect(labels(session)).toEqual(["Pasted Heading"]);
    expect(notify).not.toHaveBeenCalled();

    session.history.undo();
    expect(sectionContent(session).map((node) => node.props.id)).toEqual(["heading-1", "text-1"]);
  });

  it("cuts the selection as one step once it is copied, and pastes it back", async () => {
    const session = sessionWith();
    const clipboard = fakeClipboard();
    select(session, "text-1");

    await copySelected(session, clipboard, vi.fn(), CUT);
    expect(sectionContent(session).map((node) => node.type)).toEqual(["Heading"]);
    expect(session.ui.getState().nodeId).toBeNull();

    // A section takes the pasted Text at its end.
    select(session, "section-1");
    await pasteElements(session, clipboard, vi.fn());
    expect(sectionContent(session).map((node) => node.type)).toEqual(["Heading", "Text"]);
    expect(labels(session)).toEqual(["Cut Text", "Pasted Text"]);
  });

  it("pastes into another site with the images the elements show, in the same step", async () => {
    const first = sessionWith();
    addMedia(first, [photo]);
    first.edit("insert", "Added Hero", (draft) => {
      draft.pages[draft.homePageId]?.doc.content.push({
        type: "Hero",
        props: { id: "hero", title: "Fresh bread", image: { mediaId: photo.id } },
      });
    });
    const clipboard = fakeClipboard();
    select(first, "hero");
    await copySelected(first, clipboard, vi.fn());
    expect(clipboard.write).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ media: [expect.objectContaining({ id: "photo" })] }),
    );

    const second = sessionWith();
    await pasteElements(second, clipboard, vi.fn());

    expect(content(second).at(-1)).toMatchObject({
      type: "Hero",
      props: { image: { mediaId: "photo" } },
    });
    expect(second.history.document.getState().media[photo.id]).toMatchObject({ hash: photo.hash });
    second.history.undo();
    expect(second.history.document.getState().media).toEqual({});
  });

  it("pastes into another site with the documents the elements link to (#979)", async () => {
    const first = sessionWith();
    addMedia(first, [prices]);
    first.edit("insert", "Added Button", (draft) => {
      draft.pages[draft.homePageId]?.doc.content.push({
        type: "Button",
        props: { id: "button", label: "Our prices", link: { kind: "file", mediaId: prices.id } },
      });
    });
    const clipboard = fakeClipboard();
    select(first, "button");
    await copySelected(first, clipboard, vi.fn());

    const second = sessionWith();
    await pasteElements(second, clipboard, vi.fn());

    expect(second.history.document.getState().media[prices.id]).toMatchObject({
      hash: prices.hash,
    });
  });

  it("pastes the elements and says how many images couldn't come along, after a restart (#459)", async () => {
    const hero: NodeDoc = { type: "Hero", props: { id: "hero", image: { mediaId: photo.id } } };
    const paste = async (missingImages: number) => {
      const session = sessionWith();
      const notify = vi.fn();
      const clipboard = fakeClipboard({
        status: "elements",
        elements: { nodes: [hero], media: [] },
        missingImages,
      });
      expect(await pasteElements(session, clipboard, notify)).toBe(true);
      return notify;
    };

    expect(await paste(0)).not.toHaveBeenCalled();
    expect(await paste(1)).toHaveBeenCalledWith(plural("site.clipboard.imagesMissing", 1));
    expect(await paste(2)).toHaveBeenCalledWith(plural("site.clipboard.imagesMissing", 2));
  });

  it("keeps an image the site already has as it is", async () => {
    const session = sessionWith();
    addMedia(session, [{ ...photo, alt: "Changed since" }]);
    const hero: NodeDoc = { type: "Hero", props: { id: "hero", image: { mediaId: photo.id } } };
    const clipboard = fakeClipboard({
      status: "elements",
      elements: { nodes: [hero], media: [photo] },
      missingImages: 0,
    });

    await pasteElements(session, clipboard, vi.fn());

    expect(session.history.document.getState().media[photo.id]).toMatchObject({
      alt: "Changed since",
    });
  });

  it("leaves out an anchor the Header or Footer already uses", async () => {
    const session = sessionWith();
    session.edit("page", "Anchored the footer", (draft) => {
      draft.layout.footer.push({
        type: "Footer",
        props: { id: "footer", advanced: { anchorId: "contact" } },
      });
    });
    const section: NodeDoc = {
      type: "Section",
      props: { id: "s", advanced: { anchorId: "contact" }, content: [] },
    };

    await pasteElements(
      session,
      fakeClipboard({
        status: "elements",
        elements: { nodes: [section], media: [] },
        missingImages: 0,
      }),
      vi.fn(),
    );

    expect(content(session).at(-1)?.props).not.toHaveProperty("advanced");
  });

  it("refuses a place that doesn't take the elements, changing nothing", async () => {
    const session = sessionWith();
    const question: NodeDoc = { type: "FaqItem", props: { id: "q", question: "Open on Sundays?" } };
    const notify = vi.fn();

    expect(
      await pasteElements(
        session,
        fakeClipboard({
          status: "elements",
          elements: { nodes: [question], media: [] },
          missingImages: 0,
        }),
        notify,
      ),
    ).toBe(false);

    expect(notify).toHaveBeenCalledWith(
      "That Question can't go here: select a place that takes it, then paste.",
    );
    expect(labels(session)).toEqual([]);
  });

  it("says a pasted Columns of five holds too many, not that it can't go here (#384)", async () => {
    const session = sessionWith();
    const columns: NodeDoc = {
      type: "Columns",
      props: {
        id: "five",
        columns: ["a", "b", "c", "d", "e"].map((id) => ({
          type: "Column",
          props: { id, content: [] },
        })),
      },
    };
    const notify = vi.fn();

    expect(
      await pasteElements(
        session,
        fakeClipboard({
          status: "elements",
          elements: { nodes: [columns], media: [] },
          missingImages: 0,
        }),
        notify,
      ),
    ).toBe(false);

    expect(notify).toHaveBeenCalledWith(
      "What you're copying holds a Columns with more than four columns: remove one, then copy it again.",
    );
    expect(labels(session)).toEqual([]);
  });

  it("says when there is nothing to paste or the paste failed", async () => {
    const session = sessionWith();
    const notify = vi.fn();

    await pasteElements(session, fakeClipboard(), notify);
    await pasteElements(session, fakeClipboard({ status: "failed", reason: "read-only" }), notify);
    await pasteElements(
      session,
      fakeClipboard({ status: "failed", reason: "newer-format" }),
      notify,
    );
    await pasteElements(
      session,
      fakeClipboard({ status: "failed", reason: "older-format" }),
      notify,
    );
    await pasteElements(session, { read: vi.fn().mockRejectedValue(new Error("gone")) }, notify);

    expect(notify.mock.calls.map(([message]) => message)).toEqual([
      "Nothing copied yet: copy a section or element first.",
      "This site is read-only, so nothing can be pasted into it: update Webforge, then open the site again.",
      "That was copied in a newer version of Webforge. Update Webforge to paste it here.",
      "That was copied in an early version of Webforge, which this one can't paste. Copy it again from a site open here.",
      "Webforge couldn't paste that. Copy it again, then paste.",
    ]);
  });

  it("logs a paste that failed by the error's code (R12)", async () => {
    const session = sessionWith();
    const failures = vi.fn(async () => null);
    setFailureLog(failures);

    await pasteElements(session, { read: vi.fn().mockRejectedValue(new Error("gone")) }, vi.fn());

    expect(failures).toHaveBeenCalledExactlyOnceWith("clipboard.paste", "Error");
    setFailureLog(undefined);
  });

  it("copies nothing without a selection, and says when a copy failed", async () => {
    const session = sessionWith();
    const notify = vi.fn();
    const clipboard = {
      write: vi.fn(async () => ({ status: "failed", reason: "unknown" }) as const),
    };

    expect(await copySelected(session, clipboard, notify)).toBe(false);
    expect(clipboard.write).not.toHaveBeenCalled();

    select(session, "heading-1");
    expect(await copySelected(session, clipboard, notify, CUT)).toBe(false);
    expect(notify).toHaveBeenCalledWith("Webforge couldn't copy that. Try again.");
    // A cut whose copy failed removes nothing.
    expect(sectionContent(session)).toHaveLength(2);
  });

  it("puts several elements where the first goes, if that place takes them all", () => {
    const page = content(sessionWith());
    const heading: NodeDoc = { type: "Heading", props: { id: "h" } };
    const section: NodeDoc = { type: "Section", props: { id: "s" } };

    expect(pasteTarget(siteLibrary, page, [heading, heading], "heading-1")).toEqual({
      parentId: "section-1",
      slot: "content",
      index: 1,
    });
    expect(pasteTarget(siteLibrary, page, [heading, section], "heading-1")).toBeUndefined();
    expect(pasteTarget(siteLibrary, page, [], null)).toBeUndefined();
  });

  it("pastes no more columns than a Columns holds (2.9)", () => {
    const column = (id: string): NodeDoc => ({ type: "Column", props: { id, content: [] } });
    const columns = (id: string, count: number): NodeDoc => ({
      type: "Columns",
      props: {
        id,
        columns: Array.from({ length: count }, (_, index) => column(`${id}${index}`)),
      },
    });
    const page: NodeDoc[] = [
      {
        type: "Section",
        props: { id: "s", content: [columns("full", MAX_COLUMNS), columns("room", 1)] },
      },
    ];

    expect(pasteTarget(siteLibrary, page, [column("new")], "full1")).toBeUndefined();
    expect(pasteTarget(siteLibrary, page, [column("new")], "room0")).toEqual({
      parentId: "room",
      slot: "columns",
      index: 1,
    });
    // Four into one with room for three: none of them.
    expect(
      pasteTarget(siteLibrary, page, ["a", "b", "c", "d"].map(column), "room0"),
    ).toBeUndefined();
  });

  it("keeps to a Columns' four on a page with one over its limit elsewhere (#375)", () => {
    const column = (id: string): NodeDoc => ({ type: "Column", props: { id, content: [] } });
    const columns = (id: string, count: number): NodeDoc => ({
      type: "Columns",
      props: {
        id,
        columns: Array.from({ length: count }, (_, index) => column(`${id}${index}`)),
      },
    });
    // "over" holds five, as an old file might.
    const page: NodeDoc[] = [
      {
        type: "Section",
        props: {
          id: "s",
          content: [columns("over", MAX_COLUMNS + 1), columns("full", MAX_COLUMNS)],
        },
      },
    ];

    expect(pasteTarget(siteLibrary, page, [column("new")], "full1")).toBeUndefined();
    expect(pasteTarget(siteLibrary, page, [column("new")], "over1")).toBeUndefined();
    // What doesn't fill a slot past its limit still pastes.
    expect(pasteTarget(siteLibrary, page, [columns("new", 2)], "full")).toEqual({
      parentId: "s",
      slot: "content",
      index: 2,
    });
  });

  it("cuts past elements whose list fields hold plain items, not elements", async () => {
    const session = sessionWith();
    session.edit("insert", "Added a list", (draft) => {
      const section = draft.pages[draft.homePageId]?.doc.content[0];
      const list = section?.props.content;
      if (Array.isArray(list)) {
        list.unshift({
          type: "Text",
          props: { id: "links", text: "<p>Links</p>", items: [{ label: "Opening times" }] },
        });
      }
    });
    select(session, "text-1");

    expect(await copySelected(session, fakeClipboard(), vi.fn(), CUT)).toBe(true);

    expect(sectionContent(session).map((node) => node.props.id)).toEqual(["links", "heading-1"]);
  });

  describe("image files and copied images (F-ED-16)", () => {
    const media = (items: ImageMeta[] | MediaMeta[], rejected: RejectedFile[] = []) =>
      fakeClipboard({ status: "media", items, rejected });
    const withHero = () => {
      const session = sessionWith();
      session.edit("insert", "Added Hero", (draft) => {
        draft.pages[draft.homePageId]?.doc.content.push({
          type: "Hero",
          props: { id: "hero", title: "Fresh bread" },
        });
      });
      return session;
    };
    /** Types `text` in {@link withHeading}'s Heading, on the canvas. */
    const type = (session: EditorSession, text: string) =>
      session.edit(
        "text",
        "Edited Heading text",
        (draft) => {
          const heading = draft.pages[draft.homePageId]?.doc.content.find(
            ({ props }) => props.id === "daily",
          );
          if (heading !== undefined) heading.props.text = text;
        },
        { coalesceKey: "text:home:daily:text" },
      );
    /** What each Image among `nodes` shows, inside a Section too. */
    const imagesIn = (nodes: readonly NodeDoc[]): unknown[] =>
      nodes.flatMap(({ type, props }) => [
        ...(type === "Image" ? [props.image] : []),
        ...Object.values(props).flatMap((value) =>
          Array.isArray(value) ? imagesIn(value.filter((item) => item?.props !== undefined)) : [],
        ),
      ]);
    /** A site with a Heading, which has no picture of its own, on the page itself. */
    const withHeading = () => {
      const session = sessionWith();
      session.edit("insert", "Added Heading", (draft) => {
        draft.pages[draft.homePageId]?.doc.content.push({
          type: "Heading",
          props: { id: "daily", text: "Daily bread" },
        });
      });
      return session;
    };
    const site = (session: EditorSession) => session.history.document.getState();

    it("puts one image in the selected element's image field, joining Media in the same step", async () => {
      const session = withHero();
      select(session, "hero");

      expect(await pasteElements(session, media([photo]), vi.fn())).toBe(true);

      expect(content(session).at(-1)?.props.image).toEqual({ mediaId: photo.id });
      expect(site(session).media[photo.id]).toMatchObject({ fileName: "shop.jpg" });
      expect(labels(session).at(-1)).toBe("Pasted image “shop.jpg”");
      session.history.undo();
      expect(content(session).at(-1)?.props).not.toHaveProperty("image");
      expect(site(session).media).toEqual({});
    });

    it("says when the pasted picture cleared the alt text that described the old one (#1371)", async () => {
      const session = withHero();
      session.edit("props", "Described the Hero's picture", (draft) => {
        const hero = draft.pages[draft.homePageId]?.doc.content.at(-1);
        if (hero !== undefined) hero.props.image = { mediaId: "old", alt: "Our old shop" };
      });
      select(session, "hero");
      const notify = vi.fn();

      expect(await pasteElements(session, media([photo]), notify)).toBe(true);

      expect(content(session).at(-1)?.props.image).toEqual({ mediaId: photo.id });
      expect(notify).toHaveBeenCalledWith(
        "The old image's alt text was cleared, as it doesn't describe this one. Describe the new image here.",
      );
      // Without alt text of its own to clear, and the new picture described in Media: nothing said.
      const quiet = vi.fn();
      select(session, "hero");
      expect(
        await pasteElements(session, media([{ ...photo, id: "other" as MediaId }]), quiet),
      ).toBe(true);
      expect(quiet).not.toHaveBeenCalled();
    });

    it("says a pasted picture was changed as it was added, for ten seconds (#2861)", async () => {
      const session = sessionWith();
      const notify = vi.fn();
      const pasted = fakeClipboard({
        status: "media",
        items: [photo],
        rejected: [],
        changed: [{ id: photo.id, fileName: "shop.webp", type: "image/jpeg" }],
      });

      expect(await pasteElements(session, pasted, notify)).toBe(true);

      expect(notify).toHaveBeenCalledExactlyOnceWith("“shop.webp” was converted to a JPEG.", {
        duration: 10_000,
      });
    });

    it("keeps what a stopped paste brought in Media, placing nothing, and says how many", async () => {
      const session = withHero();
      select(session, "hero");
      const notify = vi.fn();
      const before = structuredClone(content(session));
      const announced: unknown[] = [];
      session.onEntryAdded((_entry, _kind, announcement) => announced.push(announcement));
      const pasted = {
        read: async () => ({
          status: "media" as const,
          items: [photo],
          rejected: [],
          stoppedOf: 5,
        }),
      };

      expect(await pasteElements(session, pasted, notify)).toBe(true);

      expect(content(session)).toEqual(before);
      expect(site(session).media[photo.id]).toMatchObject({ fileName: "shop.jpg" });
      // Said by the step's own Undo notice, as a stopped drop's is.
      expect(announced).toEqual(["Added 1 of 5 to Media"]);
      expect(notify).not.toHaveBeenCalled();
    });

    it("says where a picture went that came in as its paste was stopped", async () => {
      const session = withHero();
      select(session, "hero");
      const notify = vi.fn();
      const before = structuredClone(content(session));
      const pasted = {
        read: async () => ({
          status: "media" as const,
          items: [photo],
          rejected: [],
          stoppedOf: 1,
        }),
      };

      expect(await pasteElements(session, pasted, notify)).toBe(true);

      expect(content(session)).toEqual(before);
      expect(notify).toHaveBeenCalledExactlyOnceWith("Added “shop.jpg” to Media");
    });

    it("places two pastes begun together as it does one after the other", async () => {
      const second = { ...photo, id: "two" as MediaId, fileName: "two.jpg" };
      const pasteBoth = async (together: boolean) => {
        const session = withHeading();
        select(session, "daily");
        const notify = vi.fn();
        const first = pasteElements(session, media([photo]), notify);
        if (!together) await first;
        await Promise.all([first, pasteElements(session, media([second]), notify)]);
        return { placed: imagesIn(content(session)), said: notify.mock.calls };
      };

      const together = await pasteBoth(true);

      expect(together).toEqual(await pasteBoth(false));
      expect(together.placed).toEqual([{ mediaId: "two" }]);
      expect(together.said).toEqual([]);
    });

    it.each([
      ["a Heading", "daily"],
      ["a Hero", "hero"],
    ])("keeps a slow paste from replacing the one begun after it, into %s", async (_name, id) => {
      const session = id === "hero" ? withHero() : withHeading();
      select(session, id);
      const quick = { ...photo, id: "quick" as MediaId, fileName: "quick.png" };
      const answer = Promise.withResolvers<ClipboardReadResult>();
      const notify = vi.fn();

      const slow = pasteElements(session, { read: () => answer.promise }, notify);
      expect(await pasteElements(session, media([quick]), notify)).toBe(true);
      const before = structuredClone(content(session));
      answer.resolve({ status: "media", items: [photo], rejected: [] });

      expect(await slow).toBe(true);
      expect(JSON.stringify(before)).toContain('"mediaId":"quick"');
      expect(content(session)).toEqual(before);
      expect(site(session).media[photo.id]).toMatchObject({ fileName: "shop.jpg" });
      expect(notify).toHaveBeenCalledExactlyOnceWith("Added “shop.jpg” to Media");
    });

    it("knows of text the canvas still held back as a paste answered", async () => {
      const session = withHeading();
      select(session, "daily");
      session.onSendHeldText(async () => {
        type(session, "Our bread");
      });
      const notify = vi.fn();

      expect(await pasteElements(session, media([photo]), notify)).toBe(true);

      expect(session.ui.getState().nodeId).toBe("daily");
      expect(imagesIn(content(session))).toEqual([]);
      expect(notify).toHaveBeenCalledExactlyOnceWith("Added “shop.jpg” to Media");
    });

    it("pastes all the same when the canvas can't send its text, and logs why", async () => {
      const session = withHeading();
      select(session, "daily");
      session.onSendHeldText(() => Promise.reject(new TypeError("Our bread")));
      const failures = vi.fn(async () => null);
      setFailureLog(failures);

      expect(await pasteElements(session, media([photo]), vi.fn())).toBe(true);

      expect(imagesIn(content(session))).toEqual([{ mediaId: photo.id }]);
      expect(failures).toHaveBeenCalledExactlyOnceWith("clipboard.sendHeldText", "TypeError");
      setFailureLog(undefined);
    });

    it("leaves someone typing in the element they pasted into where they are", async () => {
      const session = withHeading();
      select(session, "daily");
      // Typed and left before the paste: that's no reason not to place it.
      type(session, "Our bread");
      const notify = vi.fn();

      const pasting = pasteElements(session, media([photo]), notify);
      type(session, "Our bread and cakes");
      const alsoPasting = pasteElements(
        session,
        media([{ ...photo, id: "two" as MediaId, fileName: "two.jpg" }]),
        notify,
      );
      type(session, "Our bread and cakes, daily");

      expect(await pasting).toBe(true);
      expect(await alsoPasting).toBe(true);
      expect(session.ui.getState().nodeId).toBe("daily");
      expect(imagesIn(content(session))).toEqual([]);
      expect(notify.mock.calls).toEqual([
        ["Added “shop.jpg” to Media"],
        ["Added “two.jpg” to Media"],
      ]);
      // Nothing typed since: it's placed.
      expect(
        await pasteElements(session, media([{ ...photo, id: "three" as MediaId }]), notify),
      ).toBe(true);
      expect(imagesIn(content(session))).toEqual([{ mediaId: "three" }]);
    });

    it("adds a picture to Media only when the selection moved while it was made usable (#2861)", async () => {
      const session = withHero();
      session.edit("insert", "Added Hero", (draft) => {
        draft.pages[draft.homePageId]?.doc.content.push({
          type: "Hero",
          props: { id: "other", title: "Cakes", image: { mediaId: "old", alt: "Our cakes" } },
        });
      });
      select(session, "hero");
      const notify = vi.fn();
      const before = structuredClone(content(session));

      const pasting = pasteElements(session, media([photo]), notify);
      select(session, "other");

      expect(await pasting).toBe(true);
      expect(content(session)).toEqual(before);
      expect(site(session).media[photo.id]).toMatchObject({ fileName: "shop.jpg" });
      expect(notify).toHaveBeenCalledExactlyOnceWith("Added “shop.jpg” to Media");
      // The same with an element that takes no image: none is added beside it.
      select(session, "hero");
      const again = pasteElements(session, media([{ ...photo, id: "two" as MediaId }]), vi.fn());
      select(session, "heading-1");
      expect(await again).toBe(true);
      expect(content(session)).toEqual(before);
    });

    it("puts one image in an Image element of its own when nothing selected takes one (2.9)", async () => {
      const session = sessionWith();
      const notify = vi.fn();
      select(session, "heading-1");

      expect(await pasteElements(session, media([photo]), notify)).toBe(true);

      const placed = sectionContent(session)[1];
      expect(sectionContent(session).map((node) => node.type)).toEqual([
        "Heading",
        "Image",
        "Text",
      ]);
      expect(placed?.props.image).toEqual({ mediaId: photo.id });
      expect(site(session).media[photo.id]).toMatchObject({ fileName: "shop.jpg" });
      expect(session.ui.getState().nodeId).toBe(placed?.props.id);
      expect(labels(session).at(-1)).toBe("Pasted image “shop.jpg”");
      expect(notify).not.toHaveBeenCalled();

      session.history.undo();
      expect(sectionContent(session).map((node) => node.type)).toEqual(["Heading", "Text"]);
      expect(site(session).media).toEqual({});
    });

    it("adds several images and files to Media, and says so", async () => {
      const session = sessionWith();
      const notify = vi.fn();
      select(session, "heading-1");

      await pasteElements(session, media([{ ...photo, id: "two" as MediaId }, prices]), notify);

      expect(Object.keys(site(session).media)).toEqual(["two", "prices"]);
      expect(sectionContent(session).map((node) => node.type)).toEqual(["Heading", "Text"]);
      expect(notify.mock.calls.map(([message]) => message)).toEqual([
        "Added 2 images and files to Media",
      ]);
    });

    it("keeps a PDF out of an image field, and names the files Media didn't take", async () => {
      const session = withHero();
      const notify = vi.fn();
      select(session, "hero");

      await pasteElements(
        session,
        media([prices], [{ fileName: "notes.txt", reason: "unsupported" }]),
        notify,
      );

      expect(content(session).at(-1)?.props).not.toHaveProperty("image");
      expect(site(session).media[prices.id]).toBeDefined();
      expect(notify.mock.calls.map(([message]) => message)).toEqual([
        "“notes.txt” isn't an image or file Media takes, so it wasn't added. Save it as JPEG, PNG, WebP, PDF or an Office file, then add it again.",
        "Added “prices.pdf” to Media",
      ]);
      // Nothing Media takes: nothing pasted.
      expect(
        await pasteElements(
          session,
          media([], [{ fileName: "huge.png", reason: "too-large" }]),
          notify,
        ),
      ).toBe(false);
    });
  });

  describe("a copied video address (2.11, F-ED-16)", () => {
    const address = (copied: string) => fakeClipboard({ status: "address", address: copied });
    const video = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";

    it("puts a YouTube or Vimeo address in a new Embed video, as one step that selects it", async () => {
      const session = sessionWith();
      const notify = vi.fn();
      select(session, "heading-1");

      expect(await pasteElements(session, address(video), notify)).toBe(true);

      const placed = sectionContent(session)[1];
      expect(sectionContent(session).map((node) => node.type)).toEqual([
        "Heading",
        "EmbedVideo",
        "Text",
      ]);
      expect(placed?.props.address).toBe(video);
      expect(session.ui.getState().nodeId).toBe(placed?.props.id);
      expect(labels(session).at(-1)).toBe("Added Embed video");
      expect(notify).not.toHaveBeenCalled();
      session.history.undo();
      expect(sectionContent(session).map((node) => node.type)).toEqual(["Heading", "Text"]);

      expect(await pasteElements(session, address("https://vimeo.com/76979871"), notify)).toBe(
        true,
      );
      expect(sectionContent(session)[1]?.props.address).toBe("https://vimeo.com/76979871");
    });

    it("pastes nothing for another address, or as a linked copy", async () => {
      const session = sessionWith();
      const notify = vi.fn();
      select(session, "heading-1");

      expect(await pasteElements(session, address("https://example.com/menu"), notify)).toBe(false);
      expect(await pasteElements(session, address(video), notify, true)).toBe(false);

      expect(sectionContent(session).map((node) => node.type)).toEqual(["Heading", "Text"]);
      expect(notify.mock.calls.map(([message]) => message)).toEqual([
        "Nothing copied yet: copy a section or element first.",
        "Only a shared section can be pasted as a linked copy: use Paste for this one.",
      ]);
    });

    it("says a page with nowhere for an element can't take one", async () => {
      const session = sessionWith();
      const notify = vi.fn();
      session.edit("remove", "Deleted section", (draft) => {
        const page = draft.pages[draft.homePageId];
        if (page !== undefined) page.doc.content = [];
      });

      expect(await pasteElements(session, address(video), notify)).toBe(false);

      expect(content(session)).toEqual([]);
      expect(notify).toHaveBeenCalledTimes(1);
      expect(notify.mock.calls[0]?.[0]).toContain("Embed video");
    });
  });

  describe("the shared Header and Footer (F-ED-7)", () => {
    /** The site library plus a shared Banner whose slot holds elements, as the Header could. */
    const library: ComponentLibrary = {
      components: {
        ...siteLibrary.components,
        Banner: {
          label: "Banner",
          place: "layout",
          fields: {
            content: { kind: "slot", label: "Content", allow: ["Heading"] },
            image: { kind: "media", label: "Image" },
          },
          defaults: { content: [] },
          render: () => null,
        },
      },
    };
    const withBanner = () => {
      const session = createEditorSession(() => library, starterSite());
      session.edit("page", "Added a banner", (draft) => {
        draft.layout.header.push({
          type: "Banner",
          props: {
            id: "banner",
            content: [{ type: "Heading", props: { id: "notice", text: "Closed Monday" } }],
          },
        });
      });
      return session;
    };
    const bannerContent = (session: EditorSession) =>
      session.history.document.getState().layout.header.at(-1)?.props.content;

    it("never copies or cuts the Header or Footer themselves", async () => {
      const session = sessionWith();
      const clipboard = fakeClipboard();
      const notify = vi.fn();
      select(session, "header");

      expect(await copySelected(session, clipboard, notify, CUT)).toBe(false);

      expect(clipboard.write).not.toHaveBeenCalled();
      expect(notify).toHaveBeenCalledWith(
        "The Header is on every page, so it can't be copied or cut: copy its elements instead.",
      );
      expect(session.history.document.getState().layout.header).toHaveLength(1);
    });

    it("cuts an element from the shared layout as one step, so it goes from every page", async () => {
      const session = withBanner();
      const clipboard = fakeClipboard();
      select(session, "notice");

      expect(await copySelected(session, clipboard, vi.fn(), CUT)).toBe(true);

      expect(bannerContent(session)).toEqual([]);
      expect(sectionContent(session)).toHaveLength(2);
      expect(labels(session).at(-1)).toBe("Cut shared Heading");
      session.history.undo();
      expect(bannerContent(session)).toEqual([
        { type: "Heading", props: { id: "notice", text: "Closed Monday" } },
      ]);
    });

    it("asks before cutting from the shared layout, and on No changes and copies nothing (D7)", async () => {
      const session = withBanner();
      const clipboard = fakeClipboard();
      const confirmCut = vi.fn(async () => false);
      select(session, "notice");

      expect(await copySelected(session, clipboard, vi.fn(), { confirmShared: confirmCut })).toBe(
        false,
      );

      expect(confirmCut).toHaveBeenCalledWith("Heading", { region: "header" });
      expect(clipboard.write).not.toHaveBeenCalled();
      expect(bannerContent(session)).toHaveLength(1);
      // A page's own element is cut without asking.
      select(session, "heading-1");
      expect(await copySelected(session, clipboard, vi.fn(), { confirmShared: confirmCut })).toBe(
        true,
      );
      expect(confirmCut).toHaveBeenCalledOnce();
    });

    it("says a pasted image goes into the shared layout, on every page", async () => {
      const session = withBanner();
      select(session, "banner");

      await pasteElements(
        session,
        fakeClipboard({ status: "media", items: [photo], rejected: [] }),
        vi.fn(),
      );

      expect(session.history.document.getState().layout.header.at(-1)?.props.image).toEqual({
        mediaId: photo.id,
      });
      expect(labels(session).at(-1)).toBe("Pasted image “shop.jpg” into shared Banner");
    });

    it("never takes a Header or Footer the page hides", async () => {
      const session = withBanner();
      session.edit("page", "Hid the Header", (draft) => {
        const home = draft.pages[draft.homePageId];
        if (home !== undefined) home.settings.hideHeader = true;
      });
      const clipboard = fakeClipboard();
      select(session, "notice");

      expect(await copySelected(session, clipboard, vi.fn(), CUT)).toBe(false);
      expect(clipboard.write).not.toHaveBeenCalled();
      expect(bannerContent(session)).toHaveLength(1);
    });

    it("pastes into the page, never into the shared layout, with a shared element selected", async () => {
      const session = withBanner();
      const clipboard = fakeClipboard();
      select(session, "notice");
      await copySelected(session, clipboard, vi.fn());

      await pasteElements(session, clipboard, vi.fn());

      // Where the Add panel puts a Heading with nothing selected: the end of the last section.
      expect(sectionContent(session).map((node) => node.type)).toEqual([
        "Heading",
        "Text",
        "Heading",
      ]);
      expect(sectionContent(session).at(-1)?.props.text).toBe("Closed Monday");
      expect(bannerContent(session)).toHaveLength(1);
    });
  });
});

describe("pasting into the Footer's columns (#1335, 5.39)", () => {
  /** The starter site with a Footer column holding a Text, and Menu links in a second. */
  function withColumns() {
    const site = starterSite();
    const footer = site.layout.footer.find((node) => node.type === "Footer");
    if (footer === undefined) throw new Error("no Footer");
    footer.props.columns = [
      {
        type: "FooterColumn",
        props: { id: "col", content: [{ type: "Text", props: { id: "t", text: "<p>Hi</p>" } }] },
      },
      {
        type: "FooterColumn",
        props: { id: "col-2", content: [{ type: "MenuLinks", props: { id: "menu" } }] },
      },
    ];
    const session = sessionWith(site);
    const columnTypes = (id: string) =>
      (
        ((
          session.history.document.getState().layout.footer.find((node) => node.type === "Footer")
            ?.props.columns as NodeDoc[] | undefined
        )?.find((column) => column.props.id === id)?.props.content ?? []) as NodeDoc[]
      ).map((node) => node.type);
    return { session, footerId: String(footer.props.id), columnTypes };
  }

  it("pastes beside the selected element in its column, on every page, as one shared step", async () => {
    const { session, columnTypes } = withColumns();
    const clipboard = fakeClipboard();
    // A Text from the page, copied.
    select(session, sectionContent(session).find((node) => node.type === "Text")?.props.id ?? null);
    await copySelected(session, clipboard, vi.fn());
    const before = sectionContent(session).length;
    const steps = labels(session).length;

    select(session, "t");
    expect(await pasteElements(session, clipboard, vi.fn())).toBe(true);

    expect(columnTypes("col")).toEqual(["Text", "Text"]);
    expect(sectionContent(session)).toHaveLength(before);
    expect(labels(session).slice(steps)).toEqual(["Pasted shared Text"]);
    session.history.undo();
    expect(columnTypes("col")).toEqual(["Text"]);
  });

  it("pastes at the end of the last column that takes it with the Footer itself selected", async () => {
    const { session, footerId, columnTypes } = withColumns();
    const clipboard = fakeClipboard();
    select(session, sectionContent(session).find((node) => node.type === "Text")?.props.id ?? null);
    await copySelected(session, clipboard, vi.fn());

    select(session, footerId);
    expect(await pasteElements(session, clipboard, vi.fn())).toBe(true);
    expect(columnTypes("col-2")).toEqual(["MenuLinks", "Text"]);
    expect(columnTypes("col")).toEqual(["Text"]);
  });

  it("never repeats in the Footer an anchor another page that shows it uses (#1358's review)", async () => {
    const { session } = withColumns();
    const home = session.ui.getState().pageId;
    // Home's Heading, anchored "contact".
    const heading = sectionContent(session).find((node) => node.type === "Heading");
    if (heading === undefined) throw new Error("no Heading");
    session.edit("props", "Anchored the heading", (draft) => {
      const node = draft.pages[home]?.doc.content[0]?.props.content as NodeDoc[] | undefined;
      const found = node?.find((each) => each.props.id === heading.props.id);
      if (found !== undefined) found.props.advanced = { anchorId: "contact" };
    });
    const clipboard = fakeClipboard();
    select(session, String(heading.props.id));
    await copySelected(session, clipboard, vi.fn());
    // Pasted into the Footer on another page: Home shows the Footer, with its "contact" too.
    const about = newId("page");
    session.edit("insert", "Added page “About”", (draft) => insertPage(draft, about, "About"));
    session.showPage(about);
    select(session, "t");
    expect(await pasteElements(session, clipboard, vi.fn())).toBe(true);

    const footer = session.history.document
      .getState()
      .layout.footer.find((node) => node.type === "Footer");
    const column = (footer?.props.columns as NodeDoc[] | undefined)?.[0];
    const pasted = (column?.props.content as NodeDoc[] | undefined)?.at(-1);
    expect(pasted?.type).toBe("Heading");
    expect(pasted?.props.advanced?.anchorId).not.toBe("contact");
  });

  it("puts a picture pasted from another app in the selected column (#1358's review)", async () => {
    const { session, columnTypes } = withColumns();
    const before = sectionContent(session).length;
    select(session, "t");
    const clipboard = fakeClipboard({ status: "media", items: [photo], rejected: [] });

    expect(await pasteElements(session, clipboard, vi.fn())).toBe(true);
    expect(columnTypes("col")).toEqual(["Text", "Image"]);
    expect(sectionContent(session)).toHaveLength(before);
    expect(session.history.document.getState().media[photo.id]).toBeDefined();
  });

  it("puts on the page what no column takes, and never a second Menu links in the Footer", async () => {
    const { session, footerId, columnTypes } = withColumns();
    const clipboard = fakeClipboard();
    // A Section: no column takes one, so it goes on the page, as with nothing selected.
    select(session, content(session)[0]?.props.id ?? null);
    await copySelected(session, clipboard, vi.fn());
    const sections = content(session).length;
    select(session, footerId);
    expect(await pasteElements(session, clipboard, vi.fn())).toBe(true);
    expect(content(session)).toHaveLength(sections + 1);

    // The Footer holds one Menu links already: a second isn't pasted into it.
    select(session, "menu");
    await copySelected(session, clipboard, vi.fn());
    select(session, "t");
    await pasteElements(session, clipboard, vi.fn());
    expect(
      [...columnTypes("col"), ...columnTypes("col-2")].filter((type) => type === "MenuLinks"),
    ).toHaveLength(1);
  });
});

describe("copy and paste of shared sections (1.29, F-ED-23)", () => {
  /** The starter site with its section saved as the shared section "Hours", the copy selected. */
  function saved() {
    const session = sessionWith();
    select(session, "section-1");
    saveAsSharedSection(session, "Hours");
    const [shared] = Object.values(session.history.document.getState().sharedSections);
    const copy = content(session)[0];
    if (shared === undefined || copy === undefined) throw new Error("not saved");
    return { session, shared, copy };
  }

  it("copies a copy as its section with the shared section's id; Paste as Linked Copy places another", async () => {
    const { session, shared, copy } = saved();
    const clipboard = fakeClipboard();

    await copySelected(session, clipboard, vi.fn());
    expect(clipboard.write).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ nodes: [shared.section], sharedSectionId: shared.id }),
    );
    expect(await pasteElements(session, clipboard, vi.fn(), true)).toBe(true);

    const [first, second] = content(session);
    expect(first).toBe(copy);
    expect(second).toMatchObject({
      type: SHARED_COPY_TYPE,
      props: { sharedSectionId: shared.id, anchorSuffix: "2" },
    });
    expect(session.ui.getState().nodeId).toBe(copiedNodeId(second?.props.id ?? "", "section-1"));
    expect(labels(session).at(-1)).toBe("Added a copy of “Hours”");
  });

  it("pastes a copied linked copy as a section of the page's own with Paste (Mod+V, F-ED-23)", async () => {
    const { session, shared, copy } = saved();
    const clipboard = fakeClipboard();
    await copySelected(session, clipboard, vi.fn());

    expect(await pasteElements(session, clipboard, vi.fn())).toBe(true);

    const [first, second] = content(session);
    expect(first).toBe(copy);
    expect(second?.type).toBe("Section");
    expect(second?.props.id).not.toBe(shared.section.props.id);
    expect(JSON.stringify(second)).toContain(JSON.stringify(heading(shared.section).props.text));
    expect(session.ui.getState().nodeId).toBe(second?.props.id);
    expect(labels(session).at(-1)).toBe("Pasted Section");
    // One step: undo takes the pasted section away, and the linked copy stays.
    session.history.undo();
    expect(content(session)).toEqual([copy]);
  });

  it("pastes nothing as a linked copy but a copied linked copy, and says so", async () => {
    const session = sessionWith();
    select(session, "heading-1");
    const clipboard = fakeClipboard();
    await copySelected(session, clipboard, vi.fn());
    const notify = vi.fn();
    const before = session.history.document.getState();

    expect(await pasteElements(session, clipboard, notify, true)).toBe(false);
    expect(
      await pasteElements(
        session,
        fakeClipboard({ status: "media", items: [], rejected: [] }),
        notify,
        true,
      ),
    ).toBe(false);

    expect(notify.mock.calls).toEqual([
      ["Only a shared section can be pasted as a linked copy: use Paste for this one."],
      ["Only a shared section can be pasted as a linked copy: use Paste for this one."],
    ]);
    expect(session.history.document.getState()).toBe(before);
    expect(labels(session)).toEqual([]);
  });

  it("pastes a copy into a site without its shared section as a normal section, linked or not", async () => {
    const { session, shared } = saved();
    const clipboard = fakeClipboard();
    await copySelected(session, clipboard, vi.fn());

    const other = sessionWith();
    select(other, "section-1");
    expect(await pasteElements(other, clipboard, vi.fn(), true)).toBe(true);

    const [, pasted] = content(other);
    expect(pasted?.type).toBe("Section");
    expect(pasted?.props.id).not.toBe(shared.section.props.id);
    expect(JSON.stringify(pasted)).toContain(JSON.stringify(heading(shared.section).props.text));
    expect(labels(other)).toEqual(["Pasted Section"]);
  });

  it("copies an element of a copy as a normal element, and cuts it from every copy", async () => {
    const { session, shared, copy } = saved();
    const clipboard = fakeClipboard();
    select(session, copiedNodeId(copy.props.id, "heading-1"));

    await copySelected(session, clipboard, vi.fn(), CUT);

    const [, elements] = clipboard.write.mock.calls[0] ?? [];
    expect(elements?.nodes).toEqual([heading(shared.section)]);
    expect(elements?.sharedSectionId).toBeUndefined();
    const now = session.history.document.getState().sharedSections[shared.id]?.section;
    expect((now?.props.content as NodeDoc[] | undefined)?.map((node) => node.props.id)).toEqual([
      "text-1",
    ]);
    expect(labels(session).at(-1)).toBe("Edited shared section “Hours”");
    expect(session.ui.getState().nodeId).toBeNull();
  });

  it("pastes an image into an element inside a copy, as an edit of the shared section (#234)", async () => {
    const session = sessionWith();
    session.edit("insert", "Added Hero", (draft) => {
      const section = draft.pages[draft.homePageId]?.doc.content[0];
      (section?.props.content as NodeDoc[] | undefined)?.push({
        type: "Hero",
        props: { id: "hero", title: "Fresh bread" },
      });
    });
    select(session, "section-1");
    saveAsSharedSection(session, "Hours");
    const [shared] = Object.values(session.history.document.getState().sharedSections);
    const copy = content(session)[0];
    if (shared === undefined || copy === undefined) throw new Error("not saved");
    const heroOf = () => {
      const section = session.history.document.getState().sharedSections[shared.id]?.section;
      return (section?.props.content as NodeDoc[] | undefined)?.find(
        (node) => node.props.id === "hero",
      );
    };
    select(session, copiedNodeId(copy.props.id, "hero"));

    const pasted = fakeClipboard({ status: "media", items: [photo], rejected: [] });
    expect(await pasteElements(session, pasted, vi.fn())).toBe(true);

    // The shared section holds it, so every copy shows it; the page keeps just its copy.
    expect(heroOf()?.props.image).toEqual({ mediaId: photo.id });
    expect(content(session)).toEqual([copy]);
    expect(session.history.document.getState().media[photo.id]).toMatchObject(photo);
    expect(labels(session).at(-1)).toBe("Edited shared section “Hours”");
    session.history.undo();
    expect(heroOf()?.props).not.toHaveProperty("image");
    expect(session.history.document.getState().media).toEqual({});
  });

  it("asks before cutting from inside a copy, but not before cutting a whole copy (D7)", async () => {
    const { session, shared, copy } = saved();
    const confirmCut = vi.fn(async () => false);
    select(session, copiedNodeId(copy.props.id, "heading-1"));

    expect(
      await copySelected(session, fakeClipboard(), vi.fn(), { confirmShared: confirmCut }),
    ).toBe(false);
    expect(confirmCut).toHaveBeenCalledWith("Heading", { sharedSection: shared.id });
    expect(session.history.document.getState().sharedSections[shared.id]).toBe(shared);

    // The whole copy goes from this page only.
    select(session, copiedNodeId(copy.props.id, "section-1"));
    expect(
      await copySelected(session, fakeClipboard(), vi.fn(), { confirmShared: confirmCut }),
    ).toBe(true);
    expect(confirmCut).toHaveBeenCalledOnce();
  });

  it("cuts a whole copy off the page, leaving the shared section", async () => {
    const { session, shared, copy } = saved();
    select(session, copiedNodeId(copy.props.id, "section-1"));

    await copySelected(session, fakeClipboard(), vi.fn(), CUT);

    expect(content(session)).toEqual([]);
    expect(session.history.document.getState().sharedSections[shared.id]).toBe(shared);
    expect(labels(session).at(-1)).toBe("Cut “Hours”");
  });

  it("pastes next to a selected copy, and keeps clear of its anchors", async () => {
    const start = starterSite();
    const section = start.pages[start.homePageId]?.doc.content[0];
    if (section !== undefined) section.props.advanced = { anchorId: "hours" };
    const session = sessionWith(start);
    const clipboard = fakeClipboard();
    // Copied before it's shared: a normal section with the anchor `hours`.
    select(session, "section-1");
    await copySelected(session, clipboard, vi.fn());
    saveAsSharedSection(session, "Hours");
    const copy = content(session)[0];

    select(session, copiedNodeId(copy?.props.id ?? "", "heading-1"));
    await pasteElements(session, clipboard, vi.fn());

    const [, pasted] = content(session);
    expect(pasted?.type).toBe("Section");
    // The copy shows `hours`: the pasted section can't have it too.
    expect(pasted?.props.advanced).toBeUndefined();
  });
});

/** The first element of `section`. */
function heading(section: NodeDoc): NodeDoc {
  const [first] = section.props.content as NodeDoc[];
  if (first === undefined) throw new Error("empty section");
  return first;
}

describe("pasting an item this version can't show (#2158)", () => {
  it("refuses it, saying why in words, never its type", async () => {
    const session = sessionWith();
    const notify = vi.fn();
    const clipboard = fakeClipboard({
      status: "elements",
      elements: { nodes: [{ type: "LeakedTypeName", props: { id: "gone" } }], media: [] },
      missingImages: 0,
    });

    expect(await pasteElements(session, clipboard, notify)).toBe(false);

    expect(notify).toHaveBeenCalledWith(refusal("site.clipboard.cantShow"));
    expect(JSON.stringify(notify.mock.calls)).not.toContain("LeakedTypeName");
    expect(labels(session)).toEqual([]);
  });

  it("refuses to cut one, saying why, and leaves it on the page", async () => {
    const site = starterSite();
    site.pages[site.homePageId]?.doc.content.push({
      type: "LeakedTypeName",
      props: { id: "gone" },
    });
    const session = sessionWith(site);
    session.select("gone");
    const notify = vi.fn();
    const clipboard = fakeClipboard();

    expect(await copySelected(session, clipboard, notify, CUT)).toBe(false);

    expect(notify).toHaveBeenCalledWith(refusal("site.clipboard.cantCut"));
    expect(clipboard.write).not.toHaveBeenCalled();
    expect(currentPage(session)?.doc.content.some((node) => node.props.id === "gone")).toBe(true);
    expect(labels(session)).toEqual([]);
  });
});

describe("pasting a site's own component copied before it changed (C1, #2159)", () => {
  it("keeps the pasted list's items as the component changes again", async () => {
    type ItemFields = Record<string, { readonly kind: "text"; readonly label: string }>;
    const prices = (fields: ItemFields) => ({
      prices: { kind: "list", label: "Prices", itemLabel: "Price", fields, defaults: {} } as const,
    });
    const card = testComponent("pricecard0000000", {
      label: "Price card",
      place: "section",
      fields: prices({
        name: { kind: "text", label: "Name" },
        note: { kind: "text", label: "Note" },
      }),
      defaults: {},
    });
    const start = starterSite();
    start.components[card.id] = card;
    start.pages[start.homePageId]?.doc.content.push({
      type: card.type,
      props: { id: "card", prices: [{ id: "p1", name: "Loaf", note: "Fresh" }] },
    });
    const session = sessionWith(start);
    const change = (label: string, fields: ItemFields) =>
      changeComponent(session, card.id, {
        contract: card.contract,
        source: card.source,
        descriptor: { ...card.descriptor, label, fields: prices(fields), defaults: {} },
      });
    const clipboard = fakeClipboard();

    // Copied with its note; the note goes from the component; the copy is pasted, note and all.
    session.select("card");
    expect(await copySelected(session, clipboard, vi.fn())).toBe(true);
    await change("Price card", { name: { kind: "text", label: "Name" } });
    expect(await pasteElements(session, clipboard, vi.fn())).toBe(true);
    const pasted = () =>
      content(session).filter((node) => node.type === card.type && node.props.id !== "card");
    expect(pasted()).toHaveLength(1);

    // Only renamed: the pasted card keeps its item, without the note no field names now.
    await change("Price list", { name: { kind: "text", label: "Name" } });
    const [item] = (pasted()[0]?.props.prices ?? []) as Record<string, unknown>[];
    expect(item).toMatchObject({ name: "Loaf" });
    expect(item).not.toHaveProperty("note");
  });
});
