import { render } from "@testing-library/react";
import { t } from "@webforge/i18n";
import type { Diagnostics } from "../../../shared/diagnostics.js";
import { assistantPanelArea } from "../../assistant/area.js";
import { reportProblemArea } from "../../shell/area.js";
import { COMMAND_IDS } from "../../shell/command-ids.js";
// Loaded now, as the window loads it the first time it opens: the check's clock doesn't wait for it.
import "../../shell/Diagnostics.js";
import { shellArea } from "../../shell/shell-area.js";
import { siteCheckArea } from "../../site-check/area.js";
import { showCrashNotice } from "../../start/startup-notices.js";
import { crashReportsArea } from "../../storage/area.js";
import { createFakeAssistant } from "../fake-assistant.js";
import { sessionWith } from "../fixtures.js";
import { fakePreloadApi } from "../preload.js";
import type { PreloadOverrides } from "../preload-api.js";
import { drawArea } from "./area.test-helper.js";
import {
  button,
  type CallEntry,
  click,
  noticeButton,
  settle,
  twice,
  type,
} from "./call-judge.test-helper.js";
import { windowStarting } from "./start.test-helper.js";

// The app's own calls (#3162): the Help menu's dialogs and folders, and a guide on another website.

type Draw = CallEntry["draw"];

const COUNTED: Diagnostics = {
  installId: "0c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f",
  since: Date.UTC(2026, 11, 1),
  computer: null,
  counts: [],
  timings: [],
};

/** The Help menu's dialogs, on `app`'s calls. */
const help =
  (...commands: readonly (typeof COMMAND_IDS)[keyof typeof COMMAND_IDS][]): Draw =>
  (give) => {
    const api = fakePreloadApi({
      app: {
        listLicences: async () => ({
          status: "listed",
          packages: [{ name: "zod", version: "4.0.0", licence: "MIT" }],
        }),
        openChromiumLicences: async () => true,
        getDiagnostics: async () => COUNTED,
        saveDiagnostics: async () => "saved",
        openDiagnosticsFolder: async () => true,
        clearDiagnostics: async () => COUNTED,
      },
    });
    give(api.app);
    return drawArea({ area: shellArea, api, session: sessionWith(), commands });
  };

const licences = help(COMMAND_IDS.licences);
const openLicences = async () => {
  await click(button(t("command.licences")));
  await settle();
};

const diagnostics = help(COMMAND_IDS.diagnostics);
const openDiagnostics = async () => {
  await click(button(t("command.diagnostics")));
  await settle();
};

/** Report a Problem, on `app`'s calls. */
const report =
  (given: PreloadOverrides["app"] = {}): Draw =>
  (give) => {
    const api = fakePreloadApi({
      app: {
        getReportInfo: async () => ({ version: "1.0.0", system: "Windows 11", mail: true }),
        openReport: async () => "opened",
        captureWindow: async () => ({
          status: "captured",
          preview: "data:image/jpeg;base64,/9j/4AAQ",
        }),
        saveWindowCapture: async () => "saved",
        discardWindowCapture: async () => null,
        ...given,
      },
      clipboard: { copyText: async () => null },
    });
    give(api.app);
    return drawArea({
      area: reportProblemArea,
      api,
      session: sessionWith(),
      commands: [COMMAND_IDS.reportProblem],
    });
  };

const WRITTEN = "The menu went away.";

/** Report a Problem, open, with a message written. */
const written = async () => {
  await click(button(t("command.reportProblem")));
  await settle();
  await type(t("help.report.message"), WRITTEN);
};

/** The system's Save window, which each press opens. */
const SAVED_TWICE = twice("Each press asks where to save, and saves where it's told");

/** Opened from its menu again, a dialog reads afresh. */
const READ_AGAIN = twice("The dialog covers the menu; opened again, it reads what it shows afresh");

const OPENED_TWICE = twice("It opens again, or is brought to the front, as pressed");

export const appEntries = {
  getInfo: [{ name: "The window, as it starts", draw: windowStarting("app") }],
  openCrashReports: [
    {
      name: "Open Crash Reports Folder, in the Help menu",
      draw: (give) => {
        const api = fakePreloadApi({ app: { openCrashReports: async () => true } });
        give(api.app);
        return drawArea({
          area: crashReportsArea,
          api,
          session: sessionWith(),
          commands: [COMMAND_IDS.openCrashReports],
        });
      },
      press: () => button(t("storage.command.openCrashReports")),
      excused: [OPENED_TWICE],
    },
    {
      name: "Open Crash Reports Folder, in the notice after a crash",
      draw: (give) => {
        const { app } = fakePreloadApi({
          app: { openCrashReports: async () => true, markCrashNoticeSeen: async () => null },
        });
        give(app);
        showCrashNotice(app);
        return undefined;
      },
      press: () => noticeButton(t("storage.crash.openFolder")),
      excused: [OPENED_TWICE],
    },
  ],
  openGuide: [
    {
      name: "Open Google Business Profile, in Site Check",
      draw: (give) => {
        const api = fakePreloadApi({ app: { openGuide: async () => true } });
        give(api.app);
        // Suggested once the site has an address.
        const session = sessionWith();
        session.edit("props", "Edited web address", (site) => {
          site.settings.address.url = "https://www.example.com";
        });
        return drawArea({ area: siteCheckArea, api, session, panel: "siteCheck" });
      },
      press: () => button(t("siteCheck.place.guide.businessProfile")),
      excused: [OPENED_TWICE],
    },
    {
      name: "Add Credit on OpenRouter, in the assistant's panel",
      draw: (give) => {
        const api = fakePreloadApi({
          app: { openGuide: async () => true },
          assistant: createFakeAssistant({ delayMs: 0, reply: { fail: "no-credit" } }),
        });
        give(api.app);
        return drawArea({
          area: assistantPanelArea,
          api,
          session: sessionWith(),
          panel: "assistant",
        });
      },
      before: async () => {
        await type("Message the assistant", "Hello");
        await click(button("Send"));
        await settle(200);
      },
      press: () => button(t("assistant.error.action.credits")),
      excused: [OPENED_TWICE],
    },
  ],
  listLicences: [
    {
      name: "Open-Source Licences, as it opens",
      draw: licences,
      press: () => button(t("command.licences")),
    },
  ],
  openChromiumLicences: [
    {
      name: "Chromium's Licences, in Open-Source Licences",
      draw: licences,
      before: openLicences,
      press: () => button(t("licences.chromium")),
      excused: [OPENED_TWICE],
    },
  ],
  getDiagnostics: [
    {
      name: "Diagnostics, as it opens",
      draw: diagnostics,
      press: () => button(t("command.diagnostics")),
      excused: [READ_AGAIN],
    },
  ],
  saveDiagnostics: [
    {
      name: "Save Report…, in Diagnostics",
      draw: diagnostics,
      before: openDiagnostics,
      press: () => button(t("diagnostics.save")),
      excused: [SAVED_TWICE],
    },
  ],
  openDiagnosticsFolder: [
    {
      name: "Open the Folder, in Diagnostics",
      draw: diagnostics,
      before: openDiagnostics,
      press: () => button(t("diagnostics.openFolder")),
      excused: [OPENED_TWICE],
    },
  ],
  clearDiagnostics: [
    {
      name: "Clear, once asked, in Diagnostics",
      draw: diagnostics,
      before: async () => {
        await openDiagnostics();
        await click(button(t("diagnostics.clear")));
      },
      press: () => button(t("diagnostics.confirm.clear")),
    },
  ],
  getReportInfo: [
    {
      name: "Report a Problem, as it opens",
      draw: report(),
      press: () => button(t("command.reportProblem")),
      excused: [
        READ_AGAIN,
        {
          when: "fails",
          what: "nothing is said",
          why: "The line saying what's sent leaves them out, and Copy My Message says they aren't in it",
        },
      ],
    },
  ],
  openReport: [
    {
      name: "Open a GitHub Issue, in Report a Problem",
      draw: report(),
      before: written,
      press: () => button(t("help.report.issue")),
      excused: [OPENED_TWICE],
    },
    {
      name: "Write an Email, in Report a Problem",
      draw: report(),
      before: written,
      press: () => button(t("help.report.mail")),
      excused: [OPENED_TWICE],
    },
  ],
  captureWindow: [
    {
      name: "Take a Screenshot of This Window, in Report a Problem",
      draw: report(),
      before: written,
      press: () => button(t("help.report.screenshot.take")),
    },
  ],
  saveWindowCapture: [
    {
      name: "Save Screenshot…, in Report a Problem",
      draw: report(),
      before: async () => {
        await written();
        await click(button(t("help.report.screenshot.take")));
        await settle(200);
      },
      press: () => button(t("help.report.screenshot.save")),
      excused: [SAVED_TWICE],
    },
  ],
} as const satisfies Readonly<Record<string, readonly CallEntry[]>>;
