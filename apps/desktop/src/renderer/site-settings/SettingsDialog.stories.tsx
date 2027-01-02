import type { Meta, StoryObj } from "@storybook/react-vite";
import { EditorLevelProvider } from "@webforge/editor-ui";
import { expect, waitFor } from "storybook/test";
import { DEFAULT_PREFERENCES } from "../../shared/ipc/prefs.js";
import { starterSite } from "../../shared/starter-site.js";
import { createSettingsRegistry } from "../editor/settings-registry.js";
import { codeField } from "../fields/index.js";
import { registerAppSettings, SettingsDialog } from "../settings/index.js";
import {
  appSettingsDepsForTest,
  CODE_FOR_TEST,
  preferencesForTest,
  sessionWith,
} from "../testing/fixtures.js";
import { storyPreloadApi } from "../testing/story-preload.js";
import { siteCodePart } from "./code-part.js";
import { siteSettingsPart } from "./site-part.js";

/** Settings as the window opens them: the app's parts with one device of the person's, and a site. */
function parts() {
  const registry = createSettingsRegistry();
  registerAppSettings(
    registry,
    appSettingsDepsForTest({
      preferences: preferencesForTest({
        preferences: {
          canvas: {
            ...DEFAULT_PREFERENCES.canvas,
            devices: [{ id: "kiosk", name: "Shop kiosk", width: 1080, height: 1920 }],
          },
        },
      }),
      // A beta version: Updates follows Beta until the person chooses (5.2).
      appVersion: "0.9.0",
      // A Windows install, which looks for updates by itself and says so (#1746).
      updatesAutomatic: () => true,
    }),
  );
  const site = starterSite();
  site.settings.general = { name: "Rosa's Bakery", description: "", language: "en-GB" };
  return [
    ...registry.list().flatMap((entry) => entry.open() ?? []),
    siteSettingsPart(
      site,
      () => undefined,
      () => "",
    ),
    // Advanced mode's Custom code (3.9), with code of the site's own and an allowed address.
    siteCodePart(
      {
        ...site,
        code: {
          css: ".opening-hours {\n  letter-spacing: 0.05em;\n}",
          js: 'document.documentElement.classList.add("js");',
          head: '<meta name="google-site-verification" content="abc123">',
          bodyEnd: "",
        },
        settings: { ...site.settings, allowedExternalUrls: ["https://maps.example.com"] },
      },
      () => undefined,
      {
        code: codeField({
          ...CODE_FOR_TEST,
          session: sessionWith(site),
          canvas: () => storyPreloadApi().canvas,
        }),
      },
    ),
  ];
}

const meta = {
  title: "Dialogs/Settings",
  component: SettingsDialog,
  tags: ["full-window"],
  args: {
    open: true,
    parts: parts(),
    onSaved: () => undefined,
    onCancel: () => undefined,
  },
} satisfies Meta<typeof SettingsDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

/** App › Interface: the editor's theme and its mode, under the sections of App and This site. */
export const Interface: Story = { args: { initialGroup: "interface:" } };

/** App › Devices: the person's own devices for the canvas. */
export const Devices: Story = { args: { initialGroup: "devices:" } };

/** App › Updates (5.2): Stable or Beta, Beta before 1.0 until the person chooses. */
export const Updates: Story = { args: { initialGroup: "updates:" } };

/** App › AI apps (#752): a line whose button opens AI apps, over Settings. */
export const AiApps: Story = { args: { initialGroup: "aiApps:" } };

/** This site › General, as Site → Site Settings… opens it. */
export const ThisSite: Story = { args: { initialGroup: "site:general" } };

/** This site › Custom code (3.9), in Advanced mode: the site's own code and allowed addresses. */
export const CustomCode: Story = {
  args: { initialGroup: "code:code" },
  // Its fields are the code editor's in Advanced mode.
  decorators: [
    (Story) => (
      <EditorLevelProvider level="advanced">
        <Story />
      </EditorLevelProvider>
    ),
  ],
  play: async ({ canvasElement }) => {
    const { body } = canvasElement.ownerDocument;
    await waitFor(() => expect(body.querySelectorAll(".cm-content")).toHaveLength(4), {
      timeout: 20_000,
    });
  },
};
