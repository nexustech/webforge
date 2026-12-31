import type { PreviewApi } from "../../../shared/ipc/preview.js";
import type { VersionSummary } from "../../../shared/ipc/versions.js";
import { starterSite } from "../../../shared/starter-site.js";
import { previewArea } from "../../preview/area.js";
import { COMMAND_IDS } from "../../shell/command-ids.js";
import { versionHistoryArea } from "../../versions/area.js";
import { sessionWith } from "../fixtures.js";
import { fakePreloadApi } from "../preload.js";
import { drawArea } from "./area.test-helper.js";
import {
  button,
  type CallEntry,
  click,
  menuItem,
  noticeButton,
  openMenu,
  settle,
  twice,
  underWay,
} from "./call-judge.test-helper.js";

// Preview's calls (#3138): from the File menu's commands, the phone's dialog and Version History.

type Draw = CallEntry["draw"];

/** What main tells of a page being saved. */
let tell: Parameters<PreviewApi["onSavePageProgress"]>[0] = () => undefined;
/** The save under way, which its progress names. */
let saving = "";

/** File's preview commands, main answering them well but for `given`. */
const preview =
  (given: Partial<PreviewApi> = {}): Draw =>
  (give) => {
    const api = fakePreloadApi({
      preview: {
        open: async () => "opened",
        update: async () => null,
        cancelNext: async () => null,
        phone: async () => ({ status: "ready", url: "http://192.168.1.23:5002/x/" }),
        stopPhone: async () => null,
        savePage: async () => ({ status: "saved", fileName: "Home.png", cut: false }),
        cancelSavePage: async () => null,
        onSavePageProgress: (listener) => {
          tell = listener;
          return () => undefined;
        },
        ...given,
      },
    });
    give(api.preview);
    const { preview: file, previewOnPhone, savePageImage } = COMMAND_IDS;
    const commands = [file, previewOnPhone, savePageImage];
    return drawArea({ area: previewArea, api, session: sessionWith(), commands });
  };

const VERSION: VersionSummary = {
  id: "7a2b3c4d-5e6f-4a1b-8c2d-3e4f5a6b7c8d",
  name: "Before the new menu",
  reason: "manual",
  createdAt: "2026-11-06T10:05:00.000Z",
  bytes: 524_288,
};

/** Version History, with one version. */
const versions: Draw = (give) => {
  const api = fakePreloadApi({
    preview: { openVersion: async () => ({ status: "opened" }) },
    versions: {
      list: async () => ({ status: "ok", versions: [VERSION], bytes: VERSION.bytes }),
      readSite: async () => ({ status: "ok", site: starterSite() }),
    },
  });
  give(api.preview);
  const session = sessionWith();
  return drawArea({ area: versionHistoryArea, api, session, panel: "versionHistory" });
};

export const previewEntries = {
  open: [
    {
      name: "Preview, in the File menu",
      draw: preview(),
      press: () => button("Preview"),
      excused: [twice("The browser opens the preview twice, as any link pressed twice does")],
    },
  ],
  openVersion: [
    {
      name: "Preview, in Version History",
      draw: versions,
      before: () => openMenu("More for “Before the new menu”"),
      press: () => menuItem("Preview"),
    },
  ],
  phone: [
    {
      name: "Preview on Phone…, in the File menu",
      draw: preview(),
      press: () => button("Preview on Phone…"),
      excused: [twice("Its dialog is over the menu, so it can't be pressed again")],
    },
  ],
  stopPhone: [
    {
      name: "Stop Phone Preview, in the phone's dialog",
      draw: preview(),
      before: async () => {
        await click(button("Preview on Phone…"));
        await settle();
      },
      press: () => button("Stop Phone Preview"),
      excused: [twice("It stops the same preview, which changes nothing")],
    },
  ],
  savePage: [
    {
      name: "Save Page as Image…, in the File menu",
      draw: preview(),
      press: () => button("Save Page as Image…"),
      // A file is chosen: until then the system's dialog is what shows.
      meanwhileSent: (args) => tell(String(args[3]), { stage: "starting" }),
      long: { stoppedBy: () => noticeButton("Cancel") },
    },
  ],
  cancelSavePage: [
    {
      name: "Cancel, in the notice of a page being saved",
      draw: preview({
        savePage: (_session, _content, _page, operationId) => {
          saving = operationId;
          return underWay();
        },
      }),
      before: async () => {
        await click(button("Save Page as Image…"));
        await settle();
        tell(saving, { stage: "starting" });
        await settle(1100);
      },
      press: () => noticeButton("Cancel"),
    },
  ],
} as const satisfies Readonly<Record<string, readonly CallEntry[]>>;
