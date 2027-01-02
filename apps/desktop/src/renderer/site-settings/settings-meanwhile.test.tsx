// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { EditorLevelProvider } from "@webforge/editor-ui";
import type { PageId, SiteDoc } from "@webforge/model";
import { afterEach, describe, expect, it } from "vitest";
import { createSettingsRegistry } from "../editor/settings-registry.js";
import { codeField } from "../fields/index.js";
import { registerAppSettings, registerSettingsHost } from "../settings/index.js";
import { CommandRegistryProvider } from "../shell/command-context.js";
import { createCommandRegistry } from "../shell/commands.js";
import { createWindowDialogs, WindowDialogs } from "../shell/window-dialogs.js";
import { editorOf, readyCodeEditor, typeCode } from "../testing/code-editor.test-helper.js";
import {
  appSettingsDepsForTest,
  CODE_FOR_TEST,
  preferencesForTest,
  sessionWith,
} from "../testing/fixtures.js";
import { fakePreloadApi } from "../testing/preload.js";
import { registerSiteCode } from "./code-part.js";
import { registerSiteSettings } from "./site-part.js";

// Settings open while the site changes, as when an AI app works on it (#3126).

afterEach(cleanup);
readyCodeEditor();

const api = fakePreloadApi();

const user = userEvent.setup({ delay: null });

/** The window's Settings open on a site as `prepare` leaves it, with both of its site's parts. */
async function opened(prepare: (draft: SiteDoc) => void = () => undefined) {
  const session = sessionWith();
  const edit = (change: (draft: SiteDoc) => void) =>
    act(() => session.edit("props", "AI app", change));
  edit(prepare);
  const written: [string, string][] = [];
  session.onCodeWritten((before, after) => written.push([before, after]));
  const commands = createCommandRegistry();
  const windowDialogs = createWindowDialogs();
  const settings = createSettingsRegistry();
  const preferences = preferencesForTest();
  preferences.change({ editorLevel: "advanced" });
  registerAppSettings(settings, appSettingsDepsForTest({ preferences }));
  registerSiteSettings(settings, session, () => false);
  registerSiteCode(settings, session, {
    preferences,
    commands,
    renderers: { code: codeField({ ...CODE_FOR_TEST, session, canvas: () => api.canvas }) },
  });
  registerSettingsHost({ commands, windowDialogs, settings, siteOpen: true });
  render(
    <CommandRegistryProvider registry={commands}>
      <EditorLevelProvider level="advanced">
        <WindowDialogs registry={windowDialogs} />
      </EditorLevelProvider>
    </CommandRegistryProvider>,
  );
  act(() => void settings.show("site", "general"));
  await screen.findByRole("dialog");
  const site = () => session.history.document.getState();
  return {
    session,
    site,
    edit,
    written,
    steps: () => session.history.entries().map((entry) => entry.label),
    section: (name: string) => user.click(screen.getByRole("tab", { name })),
    type: (name: RegExp, value: string) =>
      fireEvent.change(screen.getByRole("textbox", { name }), { target: { value } }),
    save: () => user.click(screen.getByRole("button", { name: "Save" })),
  };
}

const PHONE = "01134960000";

describe("Settings saved over a site that changed meanwhile (#3126)", () => {
  it("keeps what changed since, an old address and an allowed one too, in a step of its own", async () => {
    const { session, site, edit, steps, type, save } = await opened();
    const home: PageId = site().homePageId;
    edit((draft) => {
      draft.settings.contact.phone = PHONE;
      draft.settings.general.description = "Baked daily";
      draft.settings.search.keptAddresses = [{ from: "about.html", page: home }];
      draft.settings.allowedExternalUrls = ["https://maps.example.com"];
    });
    type(/Site name/, "Rosa's Bakery");
    await save();

    expect(site().settings).toMatchObject({
      general: { name: "Rosa's Bakery", description: "Baked daily" },
      contact: { phone: PHONE },
      search: { keptAddresses: [{ from: "about.html", page: home }] },
      allowedExternalUrls: ["https://maps.example.com"],
    });
    // Named for the person's section alone; undoing it leaves the rest.
    expect(steps().at(-1)).toBe("Changed Site Settings: General");
    act(() => void session.history.undo());
    expect(site().settings.contact.phone).toBe(PHONE);
  });

  it("adds no step, and puts nothing back, when nothing was changed", async () => {
    const { session, site, edit, steps, save } = await opened((draft) => {
      draft.code.css = "a{}";
    });
    act(() => void session.history.undo());
    edit((draft) => {
      draft.settings.contact.phone = PHONE;
    });
    const before = steps();
    await save();

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(site().settings.contact.phone).toBe(PHONE);
    expect(site().code.css).toBe("");
    expect(steps()).toEqual(before);
  });

  it("doesn't mark code the person never saw as theirs, while they change another part (#649)", async () => {
    const { site, edit, written, section, save } = await opened();
    edit((draft) => {
      draft.code.js = "sent();";
      draft.settings.allowedExternalUrls = ["https://cdn.example.com"];
    });
    await section("Custom Code");
    typeCode(await editorOf("Stylesheet (custom.css) (optional)"), "a{}");
    await save();

    expect(site().code).toMatchObject({ css: "a{}", js: "sent();" });
    expect(site().settings.allowedExternalUrls).toEqual(["https://cdn.example.com"]);
    expect(written).toEqual([["", "a{}"]]);
  });

  it("judges code the person changed by what they wrote it in, though it was undone since (#649)", async () => {
    const { session, site, written, section, save } = await opened((draft) => {
      draft.code.js = "sent();";
    });
    act(() => void session.history.undo());
    await section("Custom Code");
    typeCode(await editorOf("Script (custom.js) (optional)"), " mine();");
    await save();

    expect(site().code.js).toBe("sent(); mine();");
    // Over someone else's code, not over none: that would make theirs the person's.
    expect(written).toEqual([["sent();", "sent(); mine();"]]);
  });

  it("stops at a field that opened wrong, which it shows, and never for the site's newer value", async () => {
    const first = await opened((draft) => {
      draft.settings.contact.phone = "call us";
    });
    first.edit((draft) => {
      draft.settings.contact.phone = PHONE;
    });
    first.type(/Site name/, "Rosa's");
    await first.save();
    // Save goes to it: its section, the field, and what to change.
    const phone = screen.getByRole("textbox", { name: /Phone/ });
    expect(phone.getAttribute("aria-invalid")).toBe("true");
    expect(first.site().settings.contact.phone).toBe(PHONE);
    cleanup();

    const second = await opened();
    second.edit((draft) => {
      draft.settings.contact.phone = "call us";
    });
    second.type(/Site name/, "Rosa's");
    await second.save();
    expect(second.site().settings).toMatchObject({
      general: { name: "Rosa's" },
      contact: { phone: "call us" },
    });
  });
});
