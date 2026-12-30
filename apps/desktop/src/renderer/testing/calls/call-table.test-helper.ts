import type { internalChannels, ipcDomains, windowChannels } from "../../../shared/ipc-contract.js";
import { assistantEntries } from "./assistant-entries.test-helper.js";
import type { CallEntry } from "./call-judge.test-helper.js";
import { componentEntries } from "./component-entries.test-helper.js";
import { mediaEntries } from "./media-entries.test-helper.js";

// Every call the editor makes to main, and what the person is told when it goes wrong (#3100): a
// row for each, so a new call doesn't compile without one. `docs/extending.md` (_IPC domains_)
// says which row is right, and how to write an entry.
//
// Its limit: a row says that a call is tried, not that every place making it is. A second button
// that makes the same call needs an entry of its own, and nothing here asks for it.

/** One call's row. */
export type CallRow =
  /** Somebody waits for it: each place it's made from that the judge tries. */
  | { readonly covered: readonly [CallEntry, ...CallEntry[]] }
  /** Somebody waits for it, and no entry is written yet (#3038's parts 2 and 3). */
  | "not covered yet"
  /**
   * Nobody waits for it, so its failure is only logged: what kind it is, and why. A call that can
   * answer *failed* also says who hears of that.
   */
  | {
      readonly nobodyWaits:
        | "a log"
        | "a clean-up"
        | "kept for next time"
        | "work behind the scenes";
      readonly why: string;
      readonly failureHeardBy?: string;
    }
  /** Nothing in the editor makes it yet: why it's there. */
  | { readonly notUsed: string };

/** A row for each call of each domain: one missing, or one for a call that's gone, doesn't compile. */
type RowsOf<Domains> = {
  readonly [Domain in keyof Domains]: {
    readonly [Method in keyof Domains[Domain]]: CallRow;
  };
};

type CallTable = RowsOf<typeof ipcDomains>;

const COPILOT = "Signing in to GitHub, which Assistant Settings offers from #2867";

const ANSWERS_MAIN: CallRow = {
  nobodyWaits: "work behind the scenes",
  why: "The editor's answer to something main asked it: main is the one that waits",
};

export const CALLS: CallTable = {
  app: {
    getInfo: "not covered yet",
    openCrashReports: "not covered yet",
    hasCrashNotice: "not covered yet",
    markCrashNoticeSeen: {
      nobodyWaits: "kept for next time",
      why: "The notice has been read: if this fails, it shows once more at the next start",
    },
    reportError: {
      nobodyWaits: "a log",
      why: "An error of the editor's own, kept on this computer for a report",
    },
    logFailure: {
      nobodyWaits: "a log",
      why: "A failure's name and code, sent by whatever has already handled it",
    },
    setNativeMenus: {
      nobodyWaits: "work behind the scenes",
      why: "macOS's menus follow the editor's: the next change to a command sends them all again",
    },
    openGuide: "not covered yet",
    listLicences: "not covered yet",
    openChromiumLicences: "not covered yet",
    recordUsage: {
      nobodyWaits: "a log",
      why: "What the editor did, counted on this computer for Diagnostics",
    },
    getDiagnostics: "not covered yet",
    saveDiagnostics: "not covered yet",
    openDiagnosticsFolder: "not covered yet",
    clearDiagnostics: "not covered yet",
    setSpellCheckLanguage: {
      nobodyWaits: "work behind the scenes",
      why: "The spelling checker follows the site's language: without it, it keeps the last one",
    },
    getReportInfo: "not covered yet",
    openReport: "not covered yet",
    captureWindow: "not covered yet",
    saveWindowCapture: "not covered yet",
    discardWindowCapture: {
      nobodyWaits: "a clean-up",
      why: "Report a Problem's screenshot, let go as it closes: main keeps one at most",
    },
  },
  canvas: {
    compileCss: "not covered yet",
    classCatalogue: "not covered yet",
    classCss: "not covered yet",
    itemHtml: "not covered yet",
  },
  clipboard: {
    write: "not covered yet",
    read: "not covered yet",
    copyText: "not covered yet",
  },
  fonts: {
    list: "not covered yet",
    browse: "not covered yet",
    download: "not covered yet",
  },
  media: {
    import: "not covered yet",
    choose: { covered: mediaEntries.choose },
    cancelImport: "not covered yet",
    prepareThumbnails: {
      nobodyWaits: "work behind the scenes",
      why: "Small pictures made ahead of time: one that isn't is made as it's first shown",
    },
  },
  prefs: {
    get: "not covered yet",
    set: "not covered yet",
  },
  project: {
    create: "not covered yet",
    newSiteLanguage: {
      nobodyWaits: "work behind the scenes",
      why: "Start a Site opens without its choice of language, and the site starts as New Site's does",
    },
    open: "not covered yet",
    saveZip: "not covered yet",
    keptCopy: "not covered yet",
    saveKeptCopy: "not covered yet",
    openZip: "not covered yet",
    takeBusinessAbout: "not covered yet",
    close: "not covered yet",
    getCurrent: "not covered yet",
    readSite: "not covered yet",
    commit: "not covered yet",
    listRecent: "not covered yet",
    openRecent: "not covered yet",
    pinRecent: "not covered yet",
    removeRecent: "not covered yet",
    clearRecent: "not covered yet",
    getUiState: "not covered yet",
    setUiState: "not covered yet",
  },
  site: {
    export: "not covered yet",
    exportChoices: "not covered yet",
    setExportChoices: {
      nobodyWaits: "kept for next time",
      why: "The export goes on with what was chosen: the next one starts from the choices before",
    },
    openExport: "not covered yet",
    showExport: "not covered yet",
    cancelExport: "not covered yet",
    bundleFile: "not covered yet",
  },
  templates: {
    list: "not covered yet",
  },
  themes: {
    list: "not covered yet",
    keep: "not covered yet",
    remove: "not covered yet",
  },
  preview: {
    open: "not covered yet",
    nextOpened: {
      nobodyWaits: "work behind the scenes",
      why: "An AI app waits for the preview's address, not the person, and is told there is none",
    },
    cancelNext: {
      nobodyWaits: "a clean-up",
      why: "Ends an AI app's wait for the preview's address, which main also ends by itself",
    },
    openVersion: "not covered yet",
    update: {
      nobodyWaits: "work behind the scenes",
      why: "The browser's preview follows the site: the next change sends the whole site again",
    },
    show: "not covered yet",
    phone: "not covered yet",
    stopPhone: "not covered yet",
    savePage: "not covered yet",
    cancelSavePage: "not covered yet",
  },
  publish: {
    testConnection: "not covered yet",
    readHostKey: "not covered yet",
    chooseKeyFile: "not covered yet",
    destinations: "not covered yet",
    saveDestination: "not covered yet",
    removeDestination: "not covered yet",
    testSavedDestination: "not covered yet",
    publish: "not covered yet",
    drawings: "not covered yet",
    cancel: "not covered yet",
    openLive: "not covered yet",
  },
  trust: {
    untrusted: "not covered yet",
    trust: "not covered yet",
  },
  versions: {
    list: "not covered yet",
    save: "not covered yet",
    update: "not covered yet",
    delete: "not covered yet",
    cleanUp: "not covered yet",
    addPicture: {
      nobodyWaits: "work behind the scenes",
      why: "A version's small picture, drawn after the version is saved",
      failureHeardBy: "Nobody: the version is kept, and listed without a picture",
    },
    readSite: "not covered yet",
    openAsNewSite: "not covered yet",
  },
  mcp: {
    status: "not covered yet",
    setEnabled: "not covered yet",
    setUnasked: "not covered yet",
    add: "not covered yet",
    seenMoved: {
      nobodyWaits: "kept for next time",
      why: "The person has been told that AI Apps moved: if this fails, they're told once more",
    },
    install: "not covered yet",
    remove: "not covered yet",
  },
  help: {
    open: "not covered yet",
  },
  netlify: {
    status: "not covered yet",
    signIn: "not covered yet",
    cancelSignIn: "not covered yet",
    forgetSignIn: {
      nobodyWaits: "a clean-up",
      why: "A sign-in the form no longer needs, which main also forgets as the app closes",
    },
    signInWithToken: "not covered yet",
    sites: "not covered yet",
    createSite: "not covered yet",
    testSaved: "not covered yet",
    checkAccess: "not covered yet",
    saveDestination: "not covered yet",
  },
  updates: {
    status: "not covered yet",
    automatic: "not covered yet",
  },
  posts: {
    chooseFiles: "not covered yet",
  },
  assistant: {
    status: { covered: assistantEntries.status },
    setEnabled: { covered: assistantEntries.setEnabled },
    deleteKeysLeft: { covered: assistantEntries.deleteKeysLeft },
    update: { covered: assistantEntries.update },
    signIn: { covered: assistantEntries.signIn },
    finishSignIn: { covered: assistantEntries.finishSignIn },
    gitHubCode: { notUsed: COPILOT },
    gitHubSignedIn: { notUsed: COPILOT },
    gitHubSignOut: { notUsed: COPILOT },
    cancelSignIn: { covered: assistantEntries.cancelSignIn },
    setKey: { covered: assistantEntries.setKey },
    models: { covered: assistantEntries.models },
    siteConsent: { covered: assistantEntries.siteConsent },
    setSiteConsent: { covered: assistantEntries.setSiteConsent },
    send: { covered: assistantEntries.send },
    draft: { covered: assistantEntries.draft },
    cancelDraft: {
      nobodyWaits: "a clean-up",
      why: "The dialog has closed, or asked for another: main ends the draft, and drops its answer",
    },
    stop: { covered: assistantEntries.stop },
    newConversation: { covered: assistantEntries.newConversation },
    openLink: { covered: assistantEntries.openLink },
    applyHeld: { covered: assistantEntries.applyHeld },
    answer: { covered: assistantEntries.answer },
    discardHeld: { covered: assistantEntries.discardHeld },
    conversation: { covered: assistantEntries.conversation },
  },
  components: {
    draw: "not covered yet",
    check: { covered: componentEntries.check },
    chooseFile: { covered: componentEntries.chooseFile },
  },
};

/** The calls only the preload's hand-written methods make, which no domain's API has by name. */
export const INTERNAL_CALLS: RowsOf<typeof internalChannels> = {
  ai: {
    answer: ANSWERS_MAIN,
    asking: ANSWERS_MAIN,
    listening: ANSWERS_MAIN,
    briefAnswer: ANSWERS_MAIN,
  },
  media: {
    // Files dropped on Media: made by `importFiles`, which an entry gives its fault to.
    importPaths: "not covered yet",
  },
  preview: { sitePictureContent: ANSWERS_MAIN },
  project: { flushed: ANSWERS_MAIN },
};

/** The Help window's calls. */
export const WINDOW_CALLS: RowsOf<typeof windowChannels> = {
  help: { openExternal: "not covered yet" },
};
