// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FieldRendererProps } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { FONT_CATALOGUE } from "@webforge/themes";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FontsApi } from "../../../shared/ipc/fonts.js";
import { setFailureLog } from "../../log.js";
import { fakeFonts } from "../../testing/fake-fonts.js";
import { FontField } from "./FontField.js";
import { addFontPreviews, fontPreviewCss, previewFamily } from "./font-previews.js";

afterEach(() => {
  cleanup();
  setFailureLog(undefined);
});

/** The field with `value`, the computer's fonts answered by `fonts`, and what it reports. */
function setUp(
  value: unknown = { family: "Inter", fallback: "sans-serif" },
  fonts: FontsApi = fakeFonts(),
) {
  const onChange = vi.fn();
  const onCommit = vi.fn();
  const props: FieldRendererProps<"font"> = {
    id: "font",
    labelId: "font-label",
    field: { kind: "font", label: "Headings" },
    value,
    onChange,
    onCommit,
  };
  render(
    <>
      <span id="font-label">Headings</span>
      <FontField {...props} fonts={() => fonts} />
    </>,
  );
  return { onChange, onCommit, fonts, user: userEvent.setup({ delay: null }) };
}

describe("the font field (2.3a)", () => {
  it("shows the font in itself, and chooses another in the picker as one change", async () => {
    const { onChange, onCommit, user } = setUp();
    const button = screen.getByRole("button", { name: "Headings Inter" });
    expect(button.querySelector("span")?.style.fontFamily).toContain("Webforge preview Inter");

    await user.click(button);
    const picker = within(screen.getByRole("dialog", { name: "Choose a Font" }));
    await user.type(picker.getByRole("searchbox"), "Lora");
    await user.keyboard("{Enter}");

    expect(onChange).toHaveBeenCalledWith({ family: "Lora", fallback: "serif" });
    expect(onCommit).toHaveBeenCalledOnce();
  });

  it("changes nothing when the font chosen is the one it has", async () => {
    const { onChange, user } = setUp();

    await user.click(screen.getByRole("button", { name: "Headings Inter" }));
    await user.keyboard("{Enter}");

    expect(onChange).not.toHaveBeenCalled();
  });

  it("previews the font the person is on in sample text they can change", async () => {
    const { user } = setUp();

    await user.click(screen.getByRole("button", { name: "Headings Inter" }));
    const sample = screen.getByRole("textbox", { name: "Sample text" });
    fireEvent.change(sample, { target: { value: "Rosa's Bakery" } });

    expect(screen.getAllByText("Rosa's Bakery").length).toBeGreaterThan(0);
  });

  it("lists the fonts the computer has, downloaded ones too, each shown in itself (2.3c)", async () => {
    const { onChange, user } = setUp();

    await user.click(screen.getByRole("button", { name: "Headings Inter" }));
    const picker = within(screen.getByRole("dialog", { name: "Choose a Font" }));
    await user.type(picker.getByRole("searchbox"), "Comic");
    const comic = await picker.findByRole("option", { name: /Comic Neue/ });
    expect(comic.querySelector("span")?.style.fontFamily).toContain("Webforge preview Comic Neue");
    await user.keyboard("{Enter}");

    expect(onChange).toHaveBeenCalledWith({ family: "Comic Neue", fallback: "sans-serif" });
  });

  it("reaches Fontsource only when asked to browse, then downloads a font once chosen (P8)", async () => {
    const fonts = fakeFonts();
    const browse = vi.spyOn(fonts, "browse");
    const download = vi.spyOn(fonts, "download");
    const { onChange, onCommit, user } = setUp(undefined, fonts);

    await user.click(screen.getByRole("button", { name: "Headings Inter" }));
    const picker = within(screen.getByRole("dialog", { name: "Choose a Font" }));
    expect(browse).not.toHaveBeenCalled();
    await user.click(picker.getByRole("button", { name: "Browse All Fonts" }));
    expect(await picker.findByText("1 more font to download, under To download.")).toBeTruthy();
    await user.click(picker.getByRole("button", { name: "To download" }));
    // Comic Neue is already on this computer: only Lobster is to download.
    expect(picker.getAllByRole("option").map((option) => option.textContent)).toEqual([
      expect.stringContaining("Lobster"),
    ]);
    await user.dblClick(picker.getByRole("option", { name: /Lobster/ }));

    await vi.waitFor(() =>
      expect(onChange).toHaveBeenCalledWith({ family: "Lobster", fallback: "sans-serif" }),
    );
    expect(download).toHaveBeenCalledWith("lobster");
    expect(onCommit).toHaveBeenCalledOnce();
    expect(browse).toHaveBeenCalledOnce();
  });

  it("reads the computer's fonts again as the picker opens: another field's download is listed (#463)", async () => {
    const fonts = fakeFonts();
    const list = vi.spyOn(fonts, "list");
    const { user } = setUp(undefined, fonts);
    await vi.waitFor(() => expect(list).toHaveBeenCalledOnce());

    await user.click(screen.getByRole("button", { name: "Headings Inter" }));

    expect(list).toHaveBeenCalledTimes(2);
  });

  it("logs, by its code, a list of the computer's fonts it couldn't read (#990)", async () => {
    const failures = vi.fn(async () => undefined);
    setFailureLog(failures);
    const fonts = fakeFonts();
    vi.spyOn(fonts, "list").mockRejectedValue(new Error("C:\\Users\\rosa\\fonts"));
    setUp(undefined, fonts);

    await vi.waitFor(() => expect(failures).toHaveBeenCalledWith("fonts.list", expect.any(String)));
    expect(String(failures.mock.calls)).not.toContain("rosa");
  });

  it("says in the picker that the computer's fonts couldn't be read, until they are (#3138)", async () => {
    const fonts = fakeFonts();
    const list = vi.spyOn(fonts, "list").mockRejectedValue(new Error("locked"));
    const { user } = setUp(undefined, fonts);
    await user.click(screen.getByRole("button", { name: "Headings Inter" }));
    expect((await screen.findByRole("alert")).textContent).toBe(t("fonts.picker.listFailed"));
    // The bundled ones are still there to choose from.
    expect(screen.getAllByRole("option").length).toBeGreaterThan(1);

    await user.keyboard("{Escape}");
    list.mockRestore();
    await user.click(screen.getByRole("button", { name: "Headings Inter" }));
    await vi.waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });

  it("says so too when they could be read as the field was drawn, not as the picker opened (#3138)", async () => {
    const fonts = fakeFonts();
    const list = vi.spyOn(fonts, "list");
    const { user } = setUp(undefined, fonts);
    await vi.waitFor(() => expect(list).toHaveBeenCalledTimes(1));
    list.mockRejectedValue(new Error("locked"));
    await user.click(screen.getByRole("button", { name: "Headings Inter" }));
    expect((await screen.findByRole("alert")).textContent).toBe(t("fonts.picker.listFailed"));
  });

  it("keeps the latest list when an earlier read fails late (#3138)", async () => {
    const fonts = fakeFonts();
    const first = Promise.withResolvers<never>();
    const list = vi.spyOn(fonts, "list").mockReturnValueOnce(first.promise);
    const { user } = setUp(undefined, fonts);
    await user.click(screen.getByRole("button", { name: "Headings Inter" }));
    await vi.waitFor(() => expect(list).toHaveBeenCalledTimes(2));
    first.reject(new Error("locked"));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says why a font didn't download, and changes nothing", async () => {
    for (const [reason, message] of [
      [
        "offline",
        "You're offline, so “Lobster” can't be downloaded. Nothing changed. Connect to the internet, then try again.",
      ],
      ["not-allowed", "Its licence doesn't allow “Lobster” in your sites: choose another font."],
      ["damaged", "“Lobster” didn't download properly. Try again. Nothing changed."],
    ] as const) {
      const { onChange, user } = setUp(
        undefined,
        fakeFonts(() => Promise.resolve({ status: "failed", reason })),
      );
      await user.click(screen.getByRole("button", { name: "Headings Inter" }));
      const picker = within(screen.getByRole("dialog", { name: "Choose a Font" }));
      await user.click(picker.getByRole("button", { name: "Browse All Fonts" }));
      await user.click(await picker.findByRole("button", { name: "To download" }));
      await user.dblClick(picker.getByRole("option", { name: /Lobster/ }));

      expect(await screen.findByText(message)).toBeTruthy();
      expect(onChange).not.toHaveBeenCalled();
      cleanup();
    }
  });

  it("logs, by its code, a download whose call fails, and changes nothing (#2009)", async () => {
    const failures = vi.fn(async () => undefined);
    setFailureLog(failures);
    const { onChange, user } = setUp(
      undefined,
      fakeFonts(() => Promise.reject(new Error("C:\\Users\\rosa\\fonts"))),
    );
    await user.click(screen.getByRole("button", { name: "Headings Inter" }));
    const picker = within(screen.getByRole("dialog", { name: "Choose a Font" }));
    await user.click(picker.getByRole("button", { name: "Browse All Fonts" }));
    await user.click(await picker.findByRole("button", { name: "To download" }));
    await user.dblClick(picker.getByRole("option", { name: /Lobster/ }));

    await vi.waitFor(() =>
      expect(failures).toHaveBeenCalledWith("fonts.download", expect.any(String)),
    );
    expect(String(failures.mock.calls)).not.toContain("rosa");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("logs, by its code, a Browse All Fonts whose call fails, and says so (#2009)", async () => {
    const failures = vi.fn(async () => undefined);
    setFailureLog(failures);
    const { user } = setUp(
      undefined,
      fakeFonts(undefined, () => Promise.reject(new Error("C:\\Users\\rosa\\fonts"))),
    );
    await user.click(screen.getByRole("button", { name: "Headings Inter" }));
    const picker = within(screen.getByRole("dialog", { name: "Choose a Font" }));
    await user.click(picker.getByRole("button", { name: "Browse All Fonts" }));

    await vi.waitFor(() =>
      expect(failures).toHaveBeenCalledWith("fonts.browse", expect.any(String)),
    );
    expect(String(failures.mock.calls)).not.toContain("rosa");
    expect(picker.getByRole("button", { name: "Browse All Fonts" })).toBeTruthy();
  });

  it("says what Browse All Fonts found in a line already there, so it's read out (#2009)", async () => {
    const browse = Promise.withResolvers<Awaited<ReturnType<FontsApi["browse"]>>>();
    const { user } = setUp(
      undefined,
      fakeFonts(undefined, () => browse.promise),
    );
    await user.click(screen.getByRole("button", { name: "Headings Inter" }));
    const picker = within(screen.getByRole("dialog", { name: "Choose a Font" }));
    await user.click(picker.getByRole("button", { name: "Browse All Fonts" }));
    const line = screen.getByRole("dialog", { name: "Choose a Font" }).querySelector("[aria-live]");
    browse.resolve({ status: "failed", reason: "offline" });
    const said = await picker.findByText(
      /You're offline, so the fonts to download can't be listed/,
    );
    expect(said).toBe(line);
  });

  it("says when the fonts to download can't be listed, offline, and offers to try again", async () => {
    const { user } = setUp(
      undefined,
      fakeFonts(undefined, () => Promise.resolve({ status: "failed", reason: "offline" })),
    );

    await user.click(screen.getByRole("button", { name: "Headings Inter" }));
    const picker = within(screen.getByRole("dialog", { name: "Choose a Font" }));
    await user.click(picker.getByRole("button", { name: "Browse All Fonts" }));

    expect(
      await picker.findByText(
        "You're offline, so the fonts to download can't be listed now. Connect to the internet, then try again.",
      ),
    ).toBeTruthy();
    expect(picker.getByRole("button", { name: "Browse All Fonts" })).toBeTruthy();
  });

  it("says it's listing the fonts to download once that has taken a second (#2009)", async () => {
    const { user } = setUp(
      undefined,
      fakeFonts(undefined, () => new Promise(() => undefined)),
    );
    await user.click(screen.getByRole("button", { name: "Headings Inter" }));
    const picker = within(screen.getByRole("dialog", { name: "Choose a Font" }));
    await user.click(picker.getByRole("button", { name: "Browse All Fonts" }));
    expect(picker.queryByText("Listing the fonts there are to download…")).toBeNull();
    expect(await picker.findByText("Listing the fonts there are to download…")).toBeTruthy();
  });

  it("asks for a font when it has none", () => {
    setUp(null);

    expect(screen.getByRole("button", { name: "Headings Choose a Font…" })).toBeTruthy();
  });
});

describe("the font previews (2.3a)", () => {
  it("load one file of each of the app's fonts from its own scheme", () => {
    const css = fontPreviewCss();

    expect(css.match(/@font-face/g)).toHaveLength(FONT_CATALOGUE.length);
    expect(fontPreviewCss([{ family: "No File" }])).toBe("");
    expect(css).toContain('font-family: "Webforge preview Inter";');
    expect(css).toMatch(/src: url\("webforge-font:\/\/fonts\/inter-latin-wght-normal\.woff2"\)/);
    // A variable font's whole range (#463 review).
    expect(css).toContain("font-weight: 100 900;");
    expect(previewFamily({ family: "Lora", fallback: "serif" })).toBe(
      '"Webforge preview Lora", serif',
    );
  });

  it("are added to the page once", () => {
    addFontPreviews(document);
    addFontPreviews(document);

    expect(document.querySelectorAll("#webforge-font-previews")).toHaveLength(1);
  });
});
