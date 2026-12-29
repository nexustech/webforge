// @vitest-environment happy-dom

import { LOADING_DELAY_MS, toast } from "@webforge/editor-ui";
import {
  type MediaId,
  type MediaMeta,
  SHARED_COPY_TYPE,
  type SharedSectionId,
} from "@webforge/model";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MediaImportResult } from "../../shared/ipc-contract.js";
import type { AskFirst } from "../editor/ask-first.js";
import type { EditorSession } from "../editor/editor-session.js";
import { type ChooserForTest, chooserForTest } from "../testing/chooser.test-helper.js";
import {
  askFirstForTest,
  PHOTO as photo,
  preferencesForTest,
  PRICES as prices,
  sessionWith,
} from "../testing/fixtures.js";
import { spokenText } from "../testing/spoken.test-helper.js";
import { MediaPanel, type MediaPanelProps } from "./MediaPanel.js";
import { addMedia } from "./media-commands.js";

let container: HTMLDivElement;
let root: Root;
let session: EditorSession;

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  session = sessionWith();
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

const imported = (items: MediaMeta[]): MediaImportResult => ({
  status: "imported",
  items,
  rejected: [],
});

async function render(
  api: Partial<{ import: () => Promise<MediaImportResult>; chooser: ChooserForTest }> = {},
  askFirst: AskFirst = askFirstForTest(),
) {
  const media = {
    import: vi.fn<MediaPanelProps["media"]["import"]>(
      api.import ?? (async () => imported([photo])),
    ),
    // As for files from a web page: none has a path, so all are sent as bytes.
    importFiles: vi.fn(async (_session: string, _operation: string, files: readonly File[]) => ({
      result: imported([]),
      withoutPath: files.map((_, index) => index),
    })),
    ...(api.chooser ?? chooserForTest(imported([photo]))).media,
  };
  const notify = vi.fn();
  await act(async () =>
    root.render(
      <MediaPanel
        session={session}
        askFirst={askFirst}
        media={media}
        notify={notify}
        imageUrl={(item, size) => `test://${size}/${item.name}`}
      />,
    ),
  );
  return { media, notify };
}

const button = (name: string) =>
  [...container.querySelectorAll("button")].find((element) =>
    (element.getAttribute("aria-label") ?? element.textContent ?? "").includes(name),
  );
const lastLabel = () => {
  const { entries, cursor } = session.history.state.getState();
  return entries[cursor - 1]?.label;
};
const media = () => session.history.document.getState().media;

/** Presses the Cancel of the progress notice `toast.loading` was given. */
const pressCancel = (shown: unknown) =>
  (shown as { action: { onClick(event: { preventDefault(): void }): void } }).action.onClick({
    preventDefault: () => undefined,
  });

describe("MediaPanel", () => {
  it("draws without calling Media's API, which only its actions use (Storybook, 2.16)", async () => {
    const api = { import: vi.fn(), importFiles: vi.fn(), ...chooserForTest().media };
    await act(async () =>
      root.render(
        <MediaPanel
          session={session}
          askFirst={askFirstForTest()}
          media={api}
          notify={() => undefined}
        />,
      ),
    );

    expect(container.textContent).toContain("No images or files yet.");
    expect(
      [api.import, api.importFiles, api.choose, api.cancelImport].some(
        (call) => call.mock.calls.length > 0,
      ),
    ).toBe(false);
  });

  it("says when there is nothing yet, and adds files from the dialog", async () => {
    const { media: api } = await render();
    expect(container.textContent).toContain("No images or files yet.");

    await act(async () => button("Add Images or Files")?.click());

    expect(api.choose.mock.lastCall?.[2]).toEqual({ files: "several", kind: "any" });
    expect(lastLabel()).toBe("Added image “shop.jpg”");
    // The new image is chosen at once, with its details.
    expect(container.querySelector('[aria-label="“shop.jpg” details"]')).not.toBeNull();
    expect(container.querySelector("li img")?.getAttribute("src")).toBe("test://thumbnail/shop");
  });

  it("imports files dropped on the panel and says what wasn't added", async () => {
    const { media: api, notify } = await render({
      import: async () => ({
        status: "imported",
        items: [prices],
        rejected: [{ fileName: "logo.gif", reason: "unsupported" }],
      }),
    });
    const file = new File([new Uint8Array([0x25])], "prices.pdf", { type: "application/pdf" });
    const drop = new Event("drop", { bubbles: true, cancelable: true });
    Object.assign(drop, { dataTransfer: { files: [file], types: ["Files"] } });

    await act(async () => {
      container.querySelector("section")?.dispatchEvent(drop);
    });

    expect(api.import).toHaveBeenCalledWith(expect.any(String), expect.any(String), [
      { fileName: "prices.pdf", data: new Uint8Array([0x25]) },
    ]);
    expect(media()[prices.id]).toEqual(prices);
    expect(notify).toHaveBeenCalledWith(
      "“logo.gif” isn't an image or file Media takes, so it wasn't added. Save it as JPEG, PNG, WebP, PDF or an Office file, then add it again.",
      { duration: 10_000 },
    );
  });

  it("counts a slow drop in after a second, and Cancel keeps what came in, with Undo (#1745)", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const loading = vi.spyOn(toast, "loading");
    try {
      let second: (result: MediaImportResult) => void = () => undefined;
      const { media: api } = await render();
      api.import
        .mockResolvedValueOnce(imported([photo]))
        .mockImplementationOnce(() => new Promise((resolve) => (second = resolve)));
      const announced: unknown[] = [];
      session.onEntryAdded((_entry, _kind, announcement) => announced.push(announcement));
      const files = ["a.jpg", "b.pdf", "c.jpg"].map(
        (name) => new File([new Uint8Array([1])], name),
      );
      const drop = new Event("drop", { bubbles: true, cancelable: true });
      Object.assign(drop, { dataTransfer: { files, types: ["Files"] } });

      await act(async () => {
        container.querySelector("section")?.dispatchEvent(drop);
      });
      // Nothing flashes for a quick one: the notice waits the one delay.
      expect(loading).not.toHaveBeenCalled();
      await act(async () => vi.advanceTimersByTime(LOADING_DELAY_MS));
      const [title, shown] = loading.mock.calls[0] ?? [];
      expect(title).toBe("Adding to Media…");
      expect(shown).toMatchObject({ description: "1 of 3 added", action: { label: "Cancel" } });

      // Cancel while the second goes in: it stays, the third isn't sent.
      const cancel = (shown as { action: { onClick(event: { preventDefault(): void }): void } })
        .action;
      cancel.onClick({ preventDefault: () => undefined });
      await act(async () => second(imported([prices])));

      expect(api.import).toHaveBeenCalledTimes(2);
      // Main is asked to stop the request under way too: a picture it's converting (#2861).
      expect(api.cancelImport).toHaveBeenCalledExactlyOnceWith(api.import.mock.calls[0]?.[1]);
      expect(Object.keys(media())).toEqual([photo.id, prices.id]);
      // One step, said with Undo, as every step's Undo notice is.
      expect(announced).toEqual(["Added 2 of 3 to Media"]);
    } finally {
      loading.mockRestore();
      vi.useRealTimers();
    }
  });

  it("holds Add… and Replace… off, saying why, while chosen files come in, opening no second dialog (#2748)", async () => {
    addMedia(session, [photo]);
    const chooser = chooserForTest();
    const { media: api } = await render({ chooser });
    await act(async () => button("shop.jpg")?.click());
    await act(async () => button("Add Images or Files")?.click());

    for (const name of ["Add Images or Files", "Replace"]) {
      expect(button(name)?.getAttribute("aria-disabled")).toBe("true");
      await act(async () => button(name)?.click());
    }
    expect(api.choose).toHaveBeenCalledTimes(1);

    await act(async () => chooser.finish(imported([prices])));
    expect(Object.keys(media())).toEqual([photo.id, prices.id]);
    for (const name of ["Add Images or Files", "Replace"]) {
      expect(button(name)?.getAttribute("aria-disabled")).toBe("false");
    }
  });

  it("gives Add… back once chosen files failed to come in, saying why (#2748)", async () => {
    const chooser = chooserForTest();
    const { notify } = await render({ chooser });
    await act(async () => button("Add Images or Files")?.click());
    expect(button("Add Images or Files")?.getAttribute("aria-disabled")).toBe("true");

    await act(async () => chooser.finish({ status: "failed", reason: "unknown" }));

    expect(button("Add Images or Files")?.getAttribute("aria-disabled")).toBe("false");
    expect(notify).toHaveBeenCalledWith(
      "Webforge couldn't add the files. Try again, or add them one at a time.",
      { duration: 10_000 },
    );
  });

  it("counts chosen files in once they're chosen, and Cancel keeps what came in, with Undo (#2748)", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const loading = vi.spyOn(toast, "loading");
    try {
      const chooser = chooserForTest();
      const { media: api } = await render({ chooser });
      const announced: unknown[] = [];
      session.onEntryAdded((_entry, _kind, announcement) => announced.push(announcement));
      await act(async () => button("Add Images or Files")?.click());
      // The dialog is open until the files are chosen: no notice over it, however long.
      await act(async () => vi.advanceTimersByTime(10 * LOADING_DELAY_MS));
      expect(loading).not.toHaveBeenCalled();

      await act(async () => chooser.tell({ done: 1, total: 3 }));
      await act(async () => vi.advanceTimersByTime(LOADING_DELAY_MS));
      const [title, shown] = loading.mock.calls[0] ?? [];
      expect(title).toBe("Adding to Media…");
      expect(shown).toMatchObject({ description: "1 of 3 added", action: { label: "Cancel" } });
      pressCancel(shown);
      expect(api.cancelImport).toHaveBeenCalledWith(api.choose.mock.calls[0]?.[1]);
      await act(async () => chooser.finish(imported([photo])));

      expect(Object.keys(media())).toEqual([photo.id]);
      expect(announced).toEqual(["Added 1 of 3 to Media"]);
    } finally {
      loading.mockRestore();
      vi.useRealTimers();
    }
  });

  it("says no count when Cancel came once every chosen file was in (#2748)", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const loading = vi.spyOn(toast, "loading");
    try {
      const chooser = chooserForTest();
      await render({ chooser });
      const announced: unknown[] = [];
      session.onEntryAdded((_entry, _kind, announcement) => announced.push(announcement));
      await act(async () => button("Add Images or Files")?.click());
      await act(async () => chooser.tell({ done: 1, total: 1 }));
      await act(async () => vi.advanceTimersByTime(LOADING_DELAY_MS));
      // Pressed as the last file came in: main had nothing left to stop.
      pressCancel(loading.mock.calls[0]?.[1]);
      await act(async () => chooser.finish(imported([photo])));

      expect(Object.keys(media())).toEqual([photo.id]);
      expect(announced).toHaveLength(1);
      expect(announced).not.toContain("Added 1 of 1 to Media");
    } finally {
      loading.mockRestore();
      vi.useRealTimers();
    }
  });

  it("replaces nothing once the notice's Cancel has stopped the chosen file (#2748)", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const loading = vi.spyOn(toast, "loading");
    try {
      addMedia(session, [photo]);
      const chooser = chooserForTest();
      await render({ chooser });
      await act(async () => button("shop.jpg")?.click());
      await act(async () => button("Replace")?.click());
      await act(async () => chooser.tell({ done: 0, total: 1 }));
      await act(async () => vi.advanceTimersByTime(LOADING_DELAY_MS));
      const [, shown] = loading.mock.calls[0] ?? [];
      pressCancel(shown);
      const before = session.history.state.getState().entries.length;

      await act(async () =>
        chooser.finish(
          imported([{ ...photo, id: "new" as MediaId, hash: "c".repeat(64), fileName: "new.jpg" }]),
        ),
      );

      expect(session.history.state.getState().entries.length).toBe(before);
      expect(media()[photo.id]).toEqual(photo);
    } finally {
      loading.mockRestore();
      vi.useRealTimers();
    }
  });

  it("keeps what came in when a later request fails, with Undo and why (#1745)", async () => {
    const { media: api, notify } = await render();
    api.import
      .mockResolvedValueOnce(imported([photo]))
      .mockResolvedValueOnce({ status: "failed", reason: "unknown" });
    const announced: unknown[] = [];
    session.onEntryAdded((_entry, _kind, announcement) => announced.push(announcement));
    const files = ["a.jpg", "b.pdf", "c.jpg"].map((name) => new File([new Uint8Array([1])], name));
    const drop = new Event("drop", { bubbles: true, cancelable: true });
    Object.assign(drop, { dataTransfer: { files, types: ["Files"] } });

    await act(async () => {
      container.querySelector("section")?.dispatchEvent(drop);
    });

    expect(Object.keys(media())).toEqual([photo.id]);
    expect(notify).toHaveBeenCalledWith(
      "Webforge couldn't add the files. Try again, or add them one at a time.",
      { duration: 10_000 },
    );
    expect(announced).toEqual(["Added 1 of 3 to Media"]);
  });

  it("edits alt text as one undo step when the field is left", async () => {
    addMedia(session, [photo]);
    await render();
    await act(async () => button("shop.jpg")?.click());
    const input = container.querySelector<HTMLInputElement>('input[type="text"]');
    if (input === null) throw new Error("no alt text field");

    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    for (const text of ["O", "Ou", "Our shop"]) {
      await act(async () => {
        setValue?.call(input, text);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
    }
    await act(async () => {
      input.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    });

    expect(media()[photo.id]).toMatchObject({ alt: "Our shop" });
    expect(session.history.state.getState().entries.map((entry) => entry.label)).toEqual([
      "Added image “shop.jpg”",
      "Edited alt text of “shop.jpg”",
    ]);
  });

  it("crops to a preset and moves the focal point with the arrow keys", async () => {
    addMedia(session, [photo]);
    await render();
    await act(async () => button("shop.jpg")?.click());

    await act(async () => button("Square")?.click());
    expect(lastLabel()).toBe("Cropped image “shop.jpg”");
    expect(media()[photo.id]).toMatchObject({ crop: { width: 0.625, height: 1 } });

    const marker = button("Focal point");
    expect(marker?.getAttribute("aria-label")).toBe("Focal point, 50% across, 50% down");
    await act(async () => {
      marker?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    });
    expect(lastLabel()).toBe("Changed focal point of “shop.jpg”");
    expect(media()[photo.id]).toMatchObject({ focal: { x: 0.55, y: 0.5 } });
    expect(button("Focal point")?.getAttribute("aria-label")).toBe(
      "Focal point, 55% across, 50% down",
    );
  });

  it("replaces and deletes the chosen item", async () => {
    addMedia(session, [photo]);
    const { media: api } = await render();
    api.choose.mockResolvedValueOnce(
      imported([{ ...photo, id: "new" as MediaId, hash: "c".repeat(64), fileName: "new.jpg" }]),
    );
    await act(async () => button("shop.jpg")?.click());

    await act(async () => button("Replace")?.click());
    // One file, of the item's own kind (#2752).
    expect(api.choose.mock.lastCall?.[2]).toEqual({ files: "one", kind: "image" });
    expect(lastLabel()).toBe("Replaced image “shop.jpg”");
    expect(Object.keys(media())).toEqual(["photo"]);
    expect(media()[photo.id]).toMatchObject({ hash: "c".repeat(64), fileName: "new.jpg" });

    await act(async () => button("Delete")?.click());
    expect(lastLabel()).toBe("Deleted image “new.jpg”");
    expect(media()).toEqual({});
    expect(container.textContent).toContain("No images or files yet.");
  });

  it("warns before deleting an image or a document used only inside a shared section (F-ED-23)", async () => {
    addMedia(session, [photo, prices]);
    session.edit("insert", "Added a copy", (draft) => {
      draft.sharedSections["offer" as SharedSectionId] = {
        id: "offer" as SharedSectionId,
        name: "Weekly offer",
        section: {
          type: "Hero",
          props: {
            id: "h",
            title: "Offer",
            image: { mediaId: photo.id },
            buttonLink: { kind: "file", mediaId: prices.id },
          },
        },
      };
      draft.pages[draft.homePageId]?.doc.content.push({
        type: SHARED_COPY_TYPE,
        props: { id: "copy", sharedSectionId: "offer" as SharedSectionId },
      });
    });
    await render();
    await act(async () => button("shop.jpg")?.click());

    await act(async () => button("Delete")?.click());

    expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain(
      "It's used on 1 page.",
    );
    await act(async () => {
      [...document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')]
        .find((element) => element.textContent === "Cancel")
        ?.click();
    });

    await act(async () => button("prices.pdf")?.click());
    await act(async () => button("Delete")?.click());

    expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain(
      "1 page links to it.",
    );
    expect(media()[photo.id]).toEqual(photo);
    expect(media()[prices.id]).toEqual(prices);
  });

  it("warns before deleting an image only a hidden copy or an unplaced shared section uses (F-ED-23)", async () => {
    addMedia(session, [photo, prices]);
    session.edit("insert", "Added shared sections", (draft) => {
      const offer = "offer" as SharedSectionId;
      draft.sharedSections[offer] = {
        id: offer,
        name: "Weekly offer",
        section: { type: "Hero", props: { id: "h", title: "Offer", image: { mediaId: photo.id } } },
      };
      const files = "files" as SharedSectionId;
      draft.sharedSections[files] = {
        id: files,
        name: "Price lists",
        section: {
          type: "Hero",
          props: { id: "f", title: "Prices", buttonLink: { kind: "file", mediaId: prices.id } },
        },
      };
      // Hidden in Layers: still a placement, which shows the image again once shown.
      draft.pages[draft.homePageId]?.doc.content.push({
        type: SHARED_COPY_TYPE,
        props: { id: "copy", sharedSectionId: offer, hidden: true },
      });
    });
    await render();
    const dialogText = () => document.querySelector('[role="alertdialog"]')?.textContent;
    const cancel = () =>
      act(async () => {
        [...document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')]
          .find((element) => element.textContent === "Cancel")
          ?.click();
      });

    await act(async () => button("shop.jpg")?.click());
    await act(async () => button("Delete")?.click());
    expect(dialogText()).toContain("It's used on 1 page.");
    await cancel();

    // "Price lists" is on no page: deleting what it links to still warns, by its name.
    await act(async () => button("prices.pdf")?.click());
    await act(async () => button("Delete")?.click());
    expect(dialogText()).toContain(
      "The shared section “Price lists” links to it, and isn't on any page yet.",
    );
    await cancel();
    expect(media()[prices.id]).toEqual(prices);

    // Without the copy, "Weekly offer" is on no page either.
    session.edit("remove", "Deleted the copy", (draft) => {
      draft.pages[draft.homePageId]?.doc.content.pop();
    });
    await act(async () => button("shop.jpg")?.click());
    await act(async () => button("Delete")?.click());
    expect(dialogText()).toContain(
      "It's used in the shared section “Weekly offer”, which isn't on any page yet.",
    );
  });

  it("warns before deleting an image pages use, and Undo brings it back for them", async () => {
    addMedia(session, [photo]);
    // The home page places the photo in a Hero.
    session.edit("insert", "Added Hero", (draft) => {
      draft.pages[draft.homePageId]?.doc.content.push({
        type: "Hero",
        props: { id: "hero", title: "Fresh bread", image: { mediaId: photo.id } },
      });
    });
    await render();
    await act(async () => button("shop.jpg")?.click());

    await act(async () => button("Delete")?.click());
    const dialog = document.querySelector('[role="alertdialog"]');
    expect(dialog?.textContent).toContain("Delete “shop.jpg”?");
    expect(dialog?.textContent).toContain("It's used on 1 page.");
    // Cancel keeps it.
    await act(async () => {
      [...document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')]
        .find((element) => element.textContent === "Cancel")
        ?.click();
    });
    expect(media()[photo.id]).toEqual(photo);

    await act(async () => button("Delete")?.click());
    await act(async () => {
      [...document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')]
        .find((element) => element.textContent === "Delete")
        ?.click();
    });
    expect(lastLabel()).toBe("Deleted image “shop.jpg”");
    expect(media()).toEqual({});
    // Answered, the question closes (ConfirmDialog leaves that to the panel).
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
    // The placement still points at the image, so one Undo restores both.
    act(() => {
      session.history.undo();
    });
    expect(media()[photo.id]).toEqual(photo);
    const home = session.history.document.getState();
    expect(home.pages[home.homePageId]?.doc.content.at(-1)?.props.image).toEqual({
      mediaId: photo.id,
    });
  });

  it("warns before deleting an image used only as the logo for dark backgrounds, and Undo brings it back (#2948)", async () => {
    addMedia(session, [photo]);
    session.edit("props", "Changed Logo for dark backgrounds", (draft) => {
      draft.settings.general.logoOnDark = photo.id;
    });
    await render();
    await act(async () => button("shop.jpg")?.click());

    await act(async () => button("Delete")?.click());

    const dialog = document.querySelector('[role="alertdialog"]');
    expect(dialog?.textContent).toContain("Delete “shop.jpg”?");
    const pages = session.history.document.getState().pageOrder.length;
    expect(dialog?.textContent).toContain(`It's used on ${pages} page`);
    expect(media()[photo.id]).toEqual(photo);

    await act(async () => {
      [...document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')]
        .find((element) => element.textContent === "Delete")
        ?.click();
    });
    expect(media()).toEqual({});
    act(() => {
      session.history.undo();
    });
    expect(media()[photo.id]).toEqual(photo);
    expect(session.history.document.getState().settings.general.logoOnDark).toBe(photo.id);
  });

  describe("with Ask before changes… (#2543)", () => {
    /** The photo, placed in a Hero on the home page, shown in Media. */
    async function placed(askFirst: AskFirst) {
      addMedia(session, [photo]);
      session.edit("insert", "Added Hero", (draft) => {
        draft.pages[draft.homePageId]?.doc.content.push({
          type: "Hero",
          props: { id: "hero", title: "Fresh bread", image: { mediaId: photo.id } },
        });
      });
      await render({}, askFirst);
      await act(async () => button("shop.jpg")?.click());
    }
    const answer = (name: string) =>
      act(async () => {
        [...document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')]
          .find((element) => element.textContent === name)
          ?.click();
      });

    it("off, deletes an image a page uses at once, saying so, and one Undo brings it back", async () => {
      const announced: unknown[] = [];
      session.onEntryAdded((_entry, _kind, announcement) => announced.push(announcement));
      await placed(askFirstForTest({ askFirst: false, session }));
      const before = session.history.document.getState();

      await act(async () => button("Delete")?.click());

      expect(document.querySelector('[role="alertdialog"]')).toBeNull();
      expect(media()).toEqual({});
      expect(announced.at(-1)).toMatchObject({
        message: "Deleted image “shop.jpg” · It was used on 1 page",
        unasked: true,
      });
      act(() => {
        session.history.undo();
      });
      expect(session.history.document.getState()).toEqual(before);
    });

    it("offers Don't ask me again, which turns it off once Delete is chosen with it ticked", async () => {
      const preferences = preferencesForTest();
      await placed(askFirstForTest({ preferences }));

      await act(async () => button("Delete")?.click());
      const tick = document.querySelector<HTMLInputElement>('[role="alertdialog"] input');
      expect(tick?.checked).toBe(false);
      await act(async () => tick?.click());
      await answer("Delete");

      expect(media()).toEqual({});
      expect(preferences.getState().preferences.askFirst).toBe(false);
    });
  });

  it("shows a document's type icon, size and type, never a preview (1.28)", async () => {
    addMedia(session, [
      {
        ...prices,
        id: "sheet" as MediaId,
        hash: "c".repeat(64),
        name: "stock",
        fileName: "Stock.xlsx",
        mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        size: 1_468_006,
      },
    ]);
    await render();

    const tile = container.querySelector("li");
    expect(tile === null ? "" : spokenText(tile)).toBe("1.5 MBStock.xlsx");
    await act(async () => button("Stock.xlsx")?.click());
    expect(container.querySelector('[aria-label="“Stock.xlsx” details"]')?.textContent).toContain(
      "Excel spreadsheet, 1.5 MB",
    );
    expect(container.querySelector("img")).toBeNull();
  });

  it("shows a file without an image, with Replace and Delete only", async () => {
    addMedia(session, [prices]);
    const { media: api } = await render();
    await act(async () => button("prices.pdf")?.click());

    expect(container.querySelector('[aria-label="“prices.pdf” details"]')).not.toBeNull();
    expect(container.querySelector("img")).toBeNull();
    expect(button("Square")).toBeUndefined();
    api.choose.mockResolvedValueOnce({ status: "canceled" });
    await act(async () => button("Replace")?.click());
    // Links lead to it, so an image can't take its place (#2752).
    expect(api.choose.mock.lastCall?.[2]).toEqual({ files: "one", kind: "file" });
  });
});
