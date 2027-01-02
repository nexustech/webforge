import { render } from "@testing-library/react";
import { t } from "@webforge/i18n";
import { DEFAULT_PREFERENCES } from "../../../shared/ipc/prefs.js";
import type { ProjectApi } from "../../../shared/ipc/project.js";
import { starterSite } from "../../../shared/starter-site.js";
import { businessDraftOverlay } from "../../assistant/assistant-overlays.js";
import { viewTogglesArea } from "../../shell/area.js";
import { COMMAND_IDS } from "../../shell/command-ids.js";
import { windowPreferences } from "../../shell/window-preferences.js";
import { siteCheckArea } from "../../site-check/area.js";
import { closeSiteArea, keptCopyArea, saveSiteZipArea } from "../../start/area.js";
import { siteCommandsArea } from "../../start/register-site-commands.js";
import { AutosaveStatus } from "../../storage/AutosaveStatus.js";
import { createFakeAssistant } from "../fake-assistant.js";
import { sessionWith, siteWideForTest } from "../fixtures.js";
import { fakePreloadApi } from "../preload.js";
import { drawArea } from "./area.test-helper.js";
import {
  button,
  type CallEntry,
  click,
  quiet,
  settle,
  twice,
  type,
} from "./call-judge.test-helper.js";
import {
  chosen,
  resetStart,
  SAVED_NOT_OPENED,
  startApi,
  startScreen,
  told,
  windowStarting,
} from "./start.test-helper.js";

// The open site's calls (#3162): making, opening, saving and closing one, the start screen's list,
// and the window's start.

type Draw = CallEntry["draw"];

const OPENS_A_FILE = {
  noStop:
    "A site's file is read or written in seconds at most, and half a site is worse than a wait",
};
const COPIES = {
  noStop: "Half a copy is no copy: it's written in seconds, and the notice says it's going",
};

const SITE_NAME = t("newSite.name");

/** What opening or making a site can fail with that has words of its own. */
const WHY_NOT_OPENED = [
  "not-found",
  "not-a-project",
  "corrupt",
  "newer-format",
  "older-format",
  "unexpected-schema",
  "unreadable",
  "no-readable-backup",
  "backup-needs-update",
] as const;

/** File › Open Site… and its like, in the editor's window, main answering well. */
const siteCommand =
  (...commands: Parameters<typeof drawArea>[0]["commands"] & {}): Draw =>
  (give) => {
    resetStart();
    const api = startApi();
    give(api.project);
    return drawArea({ area: siteCommandsArea, api, session: sessionWith(), commands });
  };

/** The recent site's card: its picture, its name and where it is, in one button. */
const card = () => {
  const found = document.querySelector<HTMLElement>("main li button");
  if (found === null) throw new Error("No recent site is listed");
  return found;
};

/** Quick start, on its last step, its site named. */
const quickStart = async () => {
  await click(button(t("site.start.quickStart")));
  await settle();
  await click(button(t("quickStart.next")));
  await settle();
};

/** Close Site, Save a Copy as ZIP… or the kept copy's, in the open site's window. */
const openSite =
  (
    area: typeof closeSiteArea,
    command: keyof typeof COMMAND_IDS,
    given: Partial<ProjectApi>,
  ): Draw =>
  (give) => {
    const api = fakePreloadApi({
      project: { ...told, ...given },
      app: { onCopyKept: () => () => undefined },
    });
    give(api.project);
    return drawArea({ area, api, session: sessionWith(), commands: [COMMAND_IDS[command]] });
  };

/** The save status, and an edit to save: a button, as anything that changes the site does. */
const autosaving: Draw = (give) => {
  const api = fakePreloadApi({
    project: { commit: async () => ({ status: "saved" }) },
    app: { onFlushRequest: () => () => undefined },
  });
  give(api.project);
  const site = starterSite();
  const session = sessionWith(site);
  const rename = () =>
    session.edit("root", "Edited site name", (draft) => {
      draft.settings.general.name = `${draft.settings.general.name}!`;
    });
  render(
    <>
      <button type="button" onClick={rename}>
        Edit
      </button>
      <AutosaveStatus
        session={session}
        loaded={{ kind: "file", site, saved: site }}
        api={api}
        siteWide={siteWideForTest()}
      />
    </>,
  );
  // The person's own edit changes the site, whatever becomes of its save.
  return undefined;
};

/** The business step's paragraph, taken as the new site's editor opens. */
const businessStep: Draw = (give) => {
  const api = fakePreloadApi({
    assistant: createFakeAssistant({ delayMs: 0 }),
    project: { takeBusinessAbout: async () => "We bake bread in the old town." },
  });
  give(api.project);
  const Overlay = businessDraftOverlay(api, () => undefined);
  render(<Overlay session={sessionWith()} engine={undefined as never} />);
  return undefined;
};

const LISTED = "The list is read again after, and shows what main has: here, always the same";

/** Why the control the mode was switched with isn't there again when it isn't remembered. */
const SWITCHED = "The mode has switched, and its command is now the one that switches back";

export const projectEntries = {
  create: [
    {
      name: "Create, in New Site",
      draw: startScreen("project"),
      before: async () => {
        await click(button(t("site.start.new")));
        await settle();
        await type(SITE_NAME, "Rosa's Bakery");
      },
      reasons: ["not-made"],
      press: () => button(t("newSite.create")),
      meanwhileSent: chosen,
      long: OPENS_A_FILE,
    },
    {
      name: "Create, in New Site, with a site open",
      draw: siteCommand(COMMAND_IDS.newSite),
      before: async () => {
        await click(button(t("command.newSite")));
        await settle();
        await type(SITE_NAME, "Rosa's Bakery");
      },
      reasons: ["not-made"],
      answers: SAVED_NOT_OPENED,
      press: () => button(t("newSite.create")),
      meanwhileSent: chosen,
      long: OPENS_A_FILE,
      excused: [
        {
          when: "answers canceled, once saved",
          what: `what was typed is gone: ${SITE_NAME}`,
          why: "The site was made with it, and the form closes as it does for one that opens",
        },
      ],
    },
    {
      name: "Create Site, in Start a Site",
      draw: startScreen("project"),
      before: quickStart,
      press: () => button(t("quickStart.create")),
      meanwhileSent: chosen,
      long: OPENS_A_FILE,
    },
    {
      name: "Try an Example",
      draw: startScreen("project"),
      press: () => button(t("site.start.tryExample")),
      meanwhileSent: chosen,
      long: OPENS_A_FILE,
    },
  ],
  open: [
    {
      name: "Open a Site…, on the start screen",
      draw: startScreen("project"),
      reasons: WHY_NOT_OPENED,
      press: () => button(t("site.start.open")),
      meanwhileSent: chosen,
      long: OPENS_A_FILE,
    },
    {
      name: "File › Open Site…",
      draw: siteCommand(COMMAND_IDS.openSite),
      press: () => button(t("command.openSite")),
      meanwhileSent: chosen,
      long: OPENS_A_FILE,
    },
  ],
  openZip: [
    {
      name: "File › Open Site from ZIP…",
      draw: siteCommand(COMMAND_IDS.openSiteZip),
      reasons: ["not-made", "too-large"],
      answers: SAVED_NOT_OPENED,
      press: () => button(t("command.openSiteZip")),
      meanwhileSent: chosen,
      long: OPENS_A_FILE,
    },
  ],
  openRecent: [
    {
      name: "A site's card, on the start screen",
      draw: startScreen("project"),
      reasons: ["not-found"],
      press: card,
      long: OPENS_A_FILE,
    },
    {
      name: "File › Open Recent, a site",
      draw: siteCommand(`${COMMAND_IDS.openRecent}.${"a".repeat(32)}`),
      press: () => button("Rosa's Bakery"),
      long: OPENS_A_FILE,
    },
  ],
  saveZip: [
    {
      name: "File › Save a Copy as ZIP…",
      draw: openSite(saveSiteZipArea, "saveSiteZip", {
        saveZip: async () => ({ status: "saved", fileName: "Bakery.zip" }),
      }),
      reasons: ["too-large", "own-file", "not-saved", "no-answer"],
      press: () => button(t("command.saveSiteZip")),
      meanwhileSent: chosen,
      long: COPIES,
    },
  ],
  saveKeptCopy: [
    {
      name: "File › Save the Copy from Before the Update…",
      draw: openSite(keptCopyArea, "saveKeptCopy", {
        keptCopy: async () => ({
          status: "kept",
          first: "0.3.0",
          last: "0.4.0",
          keptAt: "2026-11-27T10:00:00.000Z",
          size: 4096,
        }),
        saveKeptCopy: async () => ({ status: "saved", fileName: "Bakery.wforge" }),
      }),
      reasons: ["open-site"],
      press: () => button(t("command.saveKeptCopy")),
      meanwhileSent: chosen,
      long: COPIES,
    },
  ],
  close: [
    {
      name: "File › Close Site",
      draw: openSite(closeSiteArea, "closeSite", { close: async () => "closed" }),
      alsoWell: { kept: "Its changes aren't saved, and the person chose to keep it open (#3018)" },
      press: () => button(t("command.closeSite")),
      long: {
        noStop: "The site's last changes are being saved, which stopping it would lose",
      },
    },
  ],
  getCurrent: [{ name: "The window, as it starts", draw: windowStarting("project") }],
  readSite: [
    {
      name: "The open site, as the window starts",
      draw: windowStarting("project"),
      reasons: ["damaged", "invalid", "newer-format", "older-format"],
      alsoWell: {
        empty: "A file just made, which starts as the starter site",
        none: "It was closed meanwhile, so the start screen is what's right",
      },
    },
  ],
  commit: [
    {
      name: "An edit, saved as it's made",
      draw: autosaving,
      reasons: ["read-only", "invalid", "no-copy"],
      press: () => button("Edit"),
      // Once the person has stopped for a moment.
      madeAfter: 2100,
      excused: [twice("Each edit is saved: the second is another change")],
    },
  ],
  takeBusinessAbout: [
    { name: "What Start a Site was told, as the site's editor opens", draw: businessStep },
  ],
  listRecent: [{ name: "The start screen's Recent list", draw: startScreen("project") }],
  pinRecent: [
    {
      name: "Pin, on a site's card",
      draw: startScreen("project"),
      press: () => button(t("site.start.pin", { name: "Rosa's Bakery" })),
      excused: [twice("It's pinned twice, which changes nothing"), quiet(LISTED)],
    },
  ],
  removeRecent: [
    {
      name: "Remove, on a site's card",
      draw: startScreen("project"),
      press: () => button(t("site.start.remove", { name: "Rosa's Bakery" })),
      excused: [twice("It's taken off the list twice, which changes nothing"), quiet(LISTED)],
    },
  ],
  clearRecent: [
    {
      name: "Clear Recent, once asked",
      draw: siteCommand(COMMAND_IDS.clearRecent),
      before: async () => {
        await click(button(t("command.clearRecent")));
        await settle();
      },
      press: () => button(t("site.clearRecent.confirm")),
    },
  ],
  setUiState: [
    {
      name: "Design or Content mode, from the View menu",
      draw: (give) => {
        const api = fakePreloadApi({ project: { setUiState: async () => ({ status: "saved" }) } });
        give(api.project);
        return drawArea({
          area: viewTogglesArea,
          api,
          session: sessionWith(),
          commands: [COMMAND_IDS.editorMode],
          preferences: windowPreferences(api, DEFAULT_PREFERENCES, null),
        });
      },
      reasons: ["unknown"],
      press: () => button(t("command.contentMode")),
      excused: [
        ...["fails", "answers failed", "answers failed: unknown"].map((when) => ({
          when,
          what: "nothing to press to go on",
          why: SWITCHED,
        })),
        {
          when: "answers failed",
          what: "nothing is said",
          why: "The first reason is a site no longer open, which has nothing to remember it with",
        },
        twice("It's switched, then switched back: each is a mode to remember"),
      ],
    },
    {
      name: "Ignore, in Site Check",
      draw: (give) => {
        const site = starterSite();
        const api = fakePreloadApi({
          project: { setUiState: async () => ({ status: "saved" }) },
          trust: { untrusted: async () => ({ status: "checked", untrusted: [] }) },
        });
        give(api.project);
        return drawArea({
          area: siteCheckArea,
          api,
          session: sessionWith(site),
          panel: "siteCheck",
        });
      },
      before: () => settle(1000),
      reasons: ["read-only", "unknown"],
      press: () => button(t("siteCheck.ignore.label", { item: "Site Settings › Web address" })),
      excused: [
        {
          when: "answers failed",
          what: "nothing is said",
          why: "The first reason is a site no longer open, which has nothing to remember it with",
        },
        ...["answers failed", "answers failed: read-only"].map((when) => ({
          when,
          what: "nothing to press to go on",
          why: "It's ignored while the site is open, which is all such a site can do",
        })),
      ],
    },
  ],
} as const satisfies Readonly<Record<string, readonly CallEntry[]>>;
