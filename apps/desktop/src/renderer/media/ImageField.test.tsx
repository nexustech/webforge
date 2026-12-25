// @vitest-environment happy-dom
import { fireEvent } from "@testing-library/react";
import { LOADING_DELAY_MS, Toaster } from "@webforge/editor-ui";
import type { ImageMeta, MediaId } from "@webforge/model";
import { act, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MediaImportResult } from "../../shared/ipc-contract.js";
import type { EditorSession } from "../editor/editor-session.js";
import { createImagePickRequests, type ImagePickRequests } from "../editor/image-picks.js";
import { type ChooserForTest, chooserForTest } from "../testing/chooser.test-helper.js";
import { sessionWith } from "../testing/fixtures.js";
import { spokenText } from "../testing/spoken.test-helper.js";
import { ImageField } from "./ImageField.js";
import { addMedia } from "./media-commands.js";

const image = (id: string, alt = ""): ImageMeta => ({
  id: id as MediaId,
  hash: id.padEnd(64, "0"),
  name: id,
  fileName: `${id}.jpg`,
  kind: "image",
  mimeType: "image/jpeg",
  width: 800,
  height: 600,
  alt,
});
const shop = image("a1", "Our shop front");
const cakes = image("b2");

let container: HTMLDivElement;
let root: Root;
let session: EditorSession;

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  session = sessionWith();
  addMedia(session, [shop, cakes]);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

async function render(
  value: unknown,
  chooser: ChooserForTest = chooserForTest({ status: "canceled" }),
  picks?: ImagePickRequests,
  { strict = false, toasts = false } = {},
) {
  const onChange = vi.fn();
  const onCommit = vi.fn();
  const field = (
    <>
      <ImageField
        id="field-image"
        labelId="field-image-label"
        field={{ kind: "image", label: "Image" }}
        value={value}
        onChange={onChange}
        onCommit={onCommit}
        session={session}
        media={chooser.media}
        notify={() => undefined}
        imageUrl={(item) => `test://${item.name}`}
        {...(picks === undefined ? {} : { picks })}
      />
      {/* Outside the picker, as the app has it (App.tsx). */}
      {toasts ? <Toaster theme="light" /> : null}
    </>
  );
  await act(async () => root.render(strict ? <StrictMode>{field}</StrictMode> : field));
  return { onChange, onCommit, choose: chooser.media.choose };
}

const imported = (items: ImageMeta[]): MediaImportResult => ({
  status: "imported",
  items,
  rejected: [],
});

// The picker is a dialog, outside the field: look through the whole document.
const button = (name: string) =>
  [...document.querySelectorAll("button")].find((element) =>
    (element.getAttribute("aria-label") ?? element.textContent ?? "").includes(name),
  );
const options = () => [...document.querySelectorAll<HTMLElement>('[role="option"]')];
const option = (name: string) => options().find((element) => spokenText(element) === name);
/** Double-clicks an image in the picker, which chooses it. */
const chooseImage = (name: string) =>
  act(async () => {
    option(name)?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
  });

describe("ImageField", () => {
  it("chooses an image from Media in one step", async () => {
    const { onChange, onCommit } = await render(undefined);
    expect(button("Choose an Image")?.id).toBe("field-image");

    await act(async () => button("Choose an Image")?.click());
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain("Choose an Image");
    expect(options().map(spokenText)).toEqual(["a1.jpg", "b2.jpg"]);
    await chooseImage("b2.jpg");

    expect(onChange).toHaveBeenCalledWith({ mediaId: "b2" });
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it("finds an image by its alt text, and starts on the image placed", async () => {
    await render({ mediaId: "b2" });

    await act(async () => button("Change Image")?.click());
    expect(option("b2.jpg")?.getAttribute("aria-selected")).toBe("true");
    const search = document.querySelector<HTMLInputElement>('input[type="search"]');
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    await act(async () => {
      setValue?.call(search, "shop front");
      search?.dispatchEvent(new Event("input", { bubbles: true }));
    });

    expect(options().map(spokenText)).toEqual(["a1.jpg"]);
  });

  it("shows the chosen image, drops the old image's alt override when it changes, and removes it", async () => {
    const { onChange } = await render({ mediaId: "a1", alt: "The bakery" });
    expect(container.querySelector("figure img")?.getAttribute("src")).toBe("test://a1");
    expect(container.textContent).toContain("a1.jpg");

    await act(async () => button("Change Image")?.click());
    await chooseImage("b2.jpg");
    expect(onChange).toHaveBeenLastCalledWith({ mediaId: "b2" });

    await act(async () => button("Remove Image")?.click());
    expect(onChange).toHaveBeenLastCalledWith(undefined);
  });

  /** Types `text` into the alt text field and leaves it. */
  async function typeAlt(text: string) {
    const input = container.querySelector<HTMLInputElement>('input[type="text"]');
    if (input === null) throw new Error("no alt text field");
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    await act(async () => {
      setValue?.call(input, text);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      input.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    });
    return input;
  }

  it("overrides the alt text for this placement", async () => {
    const { onChange, onCommit } = await render({ mediaId: "a1" });

    const input = await typeAlt("Shop");

    expect(input.placeholder).toBe("From Media: Our shop front");
    expect(onChange).toHaveBeenCalledWith({ mediaId: "a1", alt: "Shop" });
    expect(onCommit).toHaveBeenCalledTimes(1);
  });

  it("goes back to the image's own alt text when the override is emptied", async () => {
    const { onChange } = await render({ mediaId: "a1", alt: "Shop" });

    await typeAlt("");

    expect(onChange).toHaveBeenCalledWith({ mediaId: "a1" });
  });

  it("adds a new image to Media and places it", async () => {
    const fresh = image("c3");
    const { onChange, choose } = await render(undefined, chooserForTest(imported([fresh])));

    await act(async () => button("Choose an Image")?.click());
    await act(async () => button("Add a New Image")?.click());

    expect(choose).toHaveBeenCalled();
    expect(session.history.document.getState().media[fresh.id]).toEqual(fresh);
    expect(onChange).toHaveBeenCalledWith({ mediaId: "c3" });
  });

  it("says when the placed image is no longer in Media", async () => {
    await render({ mediaId: "gone" });

    expect(container.textContent).toContain(
      "This image is no longer in Media. Choose another one.",
    );
    expect(container.querySelector('input[type="text"]')?.getAttribute("placeholder")).toBe(
      "The image has no alt text in Media yet",
    );
  });

  it("opens its picker when the canvas asks to edit the selected element's image (F-ED-25)", async () => {
    const picks = createImagePickRequests();
    session.select("img");
    // Asked before the Edit panel showed the field: it opens once it is drawn.
    picks.request("img");
    await render(undefined, undefined, picks);
    const picker = () => document.querySelector('[role="dialog"]');
    expect(picker()?.textContent).toContain("Choose an Image");

    // Closed, focus goes back to the field's button, which opened it.
    await act(async () => button("Cancel")?.click());
    expect(picker()).toBeNull();
    // The dialog gives the focus back once it has closed, a moment later.
    await vi.waitFor(() => expect(document.activeElement?.id).toBe("field-image"));
    // Another element's image is its own field's.
    await act(async () => picks.request("other"));
    expect(picker()).toBeNull();
    await act(async () => picks.request("img"));
    expect(picker()).not.toBeNull();
  });
});

describe("ImageField, an image added after its picker has gone (#2583)", () => {
  const fresh = image("c3");
  const picker = () => document.querySelector('[role="dialog"]');
  const pickerButton = (name: string) =>
    [...(picker()?.querySelectorAll("button") ?? [])].find((element) =>
      (element.textContent ?? "").includes(name),
    );

  it("keeps it in Media, and places it nowhere, once the picker has closed", async () => {
    const chooser = chooserForTest();
    const { onChange } = await render(undefined, chooser);
    await act(async () => button("Choose an Image")?.click());
    await act(async () => button("Add a New Image")?.click());

    await act(async () => pickerButton("Cancel")?.click());
    await act(async () => chooser.finish(imported([fresh])));

    expect(session.history.document.getState().media[fresh.id]).toEqual(fresh);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("doesn't place it in the picker opened again meanwhile, which stays open", async () => {
    const chooser = chooserForTest();
    const { onChange } = await render(undefined, chooser);
    await act(async () => button("Choose an Image")?.click());
    await act(async () => button("Add a New Image")?.click());
    await act(async () => pickerButton("Cancel")?.click());
    await act(async () => button("Choose an Image")?.click());

    await act(async () => chooser.finish(imported([fresh])));

    expect(onChange).not.toHaveBeenCalled();
    expect(picker()).not.toBeNull();
    expect(session.history.document.getState().media[fresh.id]).toEqual(fresh);
  });

  it("doesn't place it on another element selected meanwhile", async () => {
    session.select("img");
    const chooser = chooserForTest();
    const { onChange } = await render(undefined, chooser);
    await act(async () => button("Choose an Image")?.click());
    await act(async () => button("Add a New Image")?.click());

    act(() => session.select("other"));
    await act(async () => chooser.finish(imported([fresh])));

    expect(onChange).not.toHaveBeenCalled();
    expect(session.history.document.getState().media[fresh.id]).toEqual(fresh);
  });

  it("places it nowhere once the field has gone, as the Edit panel hides", async () => {
    const chooser = chooserForTest();
    const { onChange } = await render(undefined, chooser);
    await act(async () => button("Choose an Image")?.click());
    await act(async () => button("Add a New Image")?.click());

    await act(async () => root.render(null));
    await act(async () => chooser.finish(imported([fresh])));

    expect(onChange).not.toHaveBeenCalled();
    expect(session.history.document.getState().media[fresh.id]).toEqual(fresh);
  });

  it("doesn't place it in the picker the canvas's Edit opened again meanwhile", async () => {
    const picks = createImagePickRequests();
    session.select("img");
    const chooser = chooserForTest();
    const { onChange } = await render(undefined, chooser, picks);
    await act(async () => button("Choose an Image")?.click());
    await act(async () => button("Add a New Image")?.click());
    await act(async () => pickerButton("Cancel")?.click());
    act(() => picks.request("img"));
    expect(picker()).not.toBeNull();

    await act(async () => chooser.finish(imported([fresh])));

    expect(onChange).not.toHaveBeenCalled();
    expect(picker()).not.toBeNull();
  });

  it("places it from the picker the canvas opened at its first drawing, in Strict Mode", async () => {
    const picks = createImagePickRequests();
    session.select("img");
    picks.request("img");
    const { onChange } = await render(undefined, chooserForTest(imported([fresh])), picks, {
      strict: true,
    });
    expect(picker()).not.toBeNull();

    await act(async () => button("Add a New Image")?.click());

    expect(onChange).toHaveBeenCalledWith({ mediaId: "c3" });
  });
});

describe("ImageField, while the images chosen are added (#2748)", () => {
  const fresh = image("c3");
  const addNew = () => button("Add a New Image");

  it("holds Add a New Image… off, saying why, and opens no second dialog for a second press", async () => {
    const chooser = chooserForTest();
    const { choose, onChange } = await render(undefined, chooser);
    await act(async () => button("Choose an Image")?.click());
    await act(async () => addNew()?.click());

    expect(addNew()?.getAttribute("aria-disabled")).toBe("true");
    await act(async () => addNew()?.click());
    expect(choose).toHaveBeenCalledTimes(1);
    // Images only: a document chosen with one is refused by name, not dropped (#2752).
    expect(choose.mock.lastCall?.[2]).toEqual({ files: "several", kind: "image" });

    await act(async () => chooser.finish(imported([fresh])));
    expect(onChange).toHaveBeenCalledWith({ mediaId: "c3" });
    // Placed, the picker closed; opened again, it can add another.
    await act(async () => button("Choose an Image")?.click());
    expect(addNew()?.getAttribute("aria-disabled")).toBe("false");
  });

  it("stops at the notice's Cancel, over the picker, which stays open: what came in stays in Media, placed nowhere", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const chooser = chooserForTest();
      const { onChange } = await render(undefined, chooser, undefined, { toasts: true });
      const announced: unknown[] = [];
      session.onEntryAdded((_entry, _kind, announcement) => announced.push(announcement));
      await act(async () => button("Choose an Image")?.click());
      await act(async () => addNew()?.click());
      // Chosen: three files are coming in, and after the one delay the notice counts them.
      await act(async () => chooser.tell({ done: 0, total: 3 }));
      await act(async () => vi.advanceTimersByTime(LOADING_DELAY_MS));
      // Sonner draws a new notice a moment after it's asked for.
      await act(async () => vi.advanceTimersByTime(1));
      const cancel = [
        ...document.querySelectorAll<HTMLButtonElement>("[data-sonner-toaster] button"),
      ].find((element) => element.textContent === "Cancel");
      expect(cancel).toBeDefined();

      // A press on the notice isn't outside the picker (#1528).
      if (cancel !== undefined) {
        fireEvent.pointerDown(cancel);
        fireEvent.click(cancel);
      }
      expect(chooser.media.cancelImport).toHaveBeenCalledWith(
        chooser.media.choose.mock.calls[0]?.[1],
      );
      await act(async () => chooser.finish(imported([fresh])));

      expect(document.querySelector('[role="dialog"]')).not.toBeNull();
      expect(onChange).not.toHaveBeenCalled();
      expect(session.history.document.getState().media[fresh.id]).toEqual(fresh);
      expect(announced).toContain("Added 1 of 3 to Media");
    } finally {
      vi.useRealTimers();
    }
  });
});
