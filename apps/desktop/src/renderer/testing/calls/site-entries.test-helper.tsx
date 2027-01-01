import { DEFAULT_EXPORT_CHOICES } from "@webforge/model";
import type { SiteApi } from "../../../shared/ipc/site.js";
import { starterSite } from "../../../shared/starter-site.js";
import { exportCommandArea } from "../../export/area.js";
import { COMMAND_IDS } from "../../shell/command-ids.js";
import { siteCheckArea } from "../../site-check/area.js";
import { sessionWith } from "../fixtures.js";
import { fakePreloadApi } from "../preload.js";
import { drawArea } from "./area.test-helper.js";
import {
  button,
  type CallEntry,
  click,
  noticeButton,
  settle,
  twice,
  underWay,
} from "./call-judge.test-helper.js";

// The export's calls and Download and Bundle's (#3138), from the export's own dialogs and from Site
// Check.

type Draw = CallEntry["draw"];

/** Export Site…, main answering well but for `given`. */
const exporting =
  (given: Partial<SiteApi> = {}): Draw =>
  (give) => {
    const site = starterSite();
    site.settings.address.url = "https://www.example.com";
    const api = fakePreloadApi({
      site: {
        export: async () => ({
          status: "exported",
          format: "folder",
          name: "bakery",
          location: "folder",
          pages: 1,
          files: 4,
          bytes: 2048,
          warnings: [],
          warningCount: 0,
        }),
        exportChoices: async () => ({ ...DEFAULT_EXPORT_CHOICES, minify: true }),
        setExportChoices: async () => null,
        openExport: async () => "opened",
        showExport: async () => "opened",
        cancelExport: async () => null,
        ...given,
      },
      trust: { untrusted: async () => ({ status: "checked", untrusted: [] }) },
    });
    give(api.site);
    const session = sessionWith(site);
    return drawArea({
      area: exportCommandArea,
      api,
      session,
      commands: [COMMAND_IDS.exportSite],
    });
  };

const choosing = async () => {
  await click(button("Export Site…"));
  await settle();
};
const exported = async () => {
  await choosing();
  await click(button("Export…"));
  await settle();
};

/** Site Check, with a script the site loads from another website. */
const loadingFromElsewhere: Draw = (give) => {
  const site = starterSite();
  site.code.head = '<script src="https://cdn.example.com/slider.js"></script>';
  const api = fakePreloadApi({
    site: {
      bundleFile: async () => ({
        status: "bundled",
        files: [],
      }),
    },
    trust: { untrusted: async () => ({ status: "checked", untrusted: [] }) },
  });
  give(api.site);
  return drawArea({ area: siteCheckArea, api, session: sessionWith(site), panel: "siteCheck" });
};

/** Site Check, main weighing the site's pages well but for `given`. */
const weighing =
  (given: Partial<SiteApi> = {}): Draw =>
  (give) => {
    const api = fakePreloadApi({
      site: {
        pageSizes: async () => ({
          status: "measured",
          sizes: { pages: [], leftOut: { untrusted: false, other: false } },
        }),
        cancelExport: async () => null,
        ...given,
      },
      trust: { untrusted: async () => ({ status: "checked", untrusted: [] }) },
    });
    give(api.site);
    return drawArea({
      area: siteCheckArea,
      api,
      session: sessionWith(starterSite()),
      panel: "siteCheck",
    });
  };

const twiceOpened = twice("It opens twice, as any link pressed twice does");

export const siteEntries = {
  export: [
    {
      name: "Export…, in the export's dialog",
      draw: exporting(),
      before: choosing,
      press: () => button("Export…"),
      long: { stoppedBy: () => noticeButton("Cancel") },
    },
  ],
  pageSizes: [
    {
      name: "Check Page Sizes, in Site Check",
      draw: weighing(),
      press: () => button("Check Page Sizes"),
      long: { stoppedBy: () => noticeButton("Cancel") },
    },
  ],
  exportChoices: [
    {
      name: "Export Site…, whose dialog starts from the last choices",
      draw: exporting(),
      press: () => button("Export Site…"),
    },
  ],
  openExport: [
    {
      name: "Open in Browser, in Site Exported",
      draw: exporting(),
      before: exported,
      press: () => button("Open in Browser"),
      excused: [twiceOpened],
    },
  ],
  showExport: [
    {
      name: "Show the Folder, in Site Exported",
      draw: exporting(),
      before: exported,
      press: () => button("Show the Folder"),
      excused: [twiceOpened],
    },
  ],
  cancelExport: [
    {
      name: "Cancel, in the notice of an export",
      draw: exporting({ export: underWay }),
      before: exported,
      press: () => noticeButton("Cancel"),
    },
    {
      name: "Cancel, in the notice of a check of page sizes",
      draw: weighing({ pageSizes: underWay }),
      before: async () => {
        await click(button("Check Page Sizes"));
        await settle();
      },
      press: () => noticeButton("Cancel"),
    },
  ],
  bundleFile: [
    {
      name: "Download and Bundle, from Site Check",
      draw: loadingFromElsewhere,
      before: async () => {
        await settle(1000);
        await click(button("Fix: Custom Code › HTML in every page's head"));
        await settle();
      },
      press: () => button("Download and Bundle"),
      long: {
        noStop: "Main gives up on a file that stops coming, and the notice then gives way to why",
      },
    },
  ],
} as const satisfies Readonly<Record<string, readonly CallEntry[]>>;
