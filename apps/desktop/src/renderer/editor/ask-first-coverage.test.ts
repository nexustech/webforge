import { describe, expect, it } from "vitest";

// Every question Ask before changes that reach beyond this page covers (#2543), where it's asked,
// and what its notice says after its step's label: the pages it reached ("pages", the site-wide
// question's own line in the past), a line of its own in the past ("line"), or nothing, chosen on
// purpose ("label only", `LABEL_ONLY`). A question made skippable, or skipped, that isn't listed
// here fails, so each new one decides what its notice says. So does a `ConfirmDialog` not listed in
// `DIALOGS`, as covered or always asking.

type Reach = "pages" | "line" | "label only";

const COVERED: readonly {
  readonly question: string;
  readonly in: string;
  readonly reach: Reach;
  /** How many of its questions that file asks, when more than one. */
  readonly count?: number;
}[] = [
  { question: "Delete Page", in: "site/register-site-panel.tsx", reach: "pages" },
  {
    question: "Apply Look to Every ‹item› on the Site",
    in: "clipboard/apply-look.ts",
    reach: "pages",
  },
  { question: "Replace All", in: "find/find-actions.ts", reach: "pages" },
  {
    question: "Delete a shared section that's on a page",
    in: "shared-sections/SharedSectionCommands.tsx",
    reach: "pages",
  },
  {
    question: "Delete a section or an element made for the site that's on a page (#2165)",
    in: "add/remove-own-component.ts",
    reach: "pages",
  },
  {
    question:
      "Remove an element from the shared Header or Footer, a blog's design or a linked copy",
    in: "editor/shared-confirmations.ts",
    reach: "pages",
    count: 3,
  },
  {
    question: "Switch Theme, Make It the Theme's Look, and a new theme of your own",
    in: "theme/theme-edits.ts",
    reach: "pages",
  },
  {
    question: "Media's Delete for an image or file in use",
    in: "media/MediaPanel.tsx",
    reach: "line",
  },
  { question: "Delete Blog", in: "site/PagesPanel.tsx", reach: "line" },
  { question: "Restore Version", in: "versions/version-actions.ts", reach: "label only" },
];

/**
 * Every `ConfirmDialog` the renderer draws, by its file, and what it decided: a question the
 * preference covers, listed above, or one that always asks, and why. A new one fails until it's
 * listed here, so a change Undo reverses can't be asked about without deciding either way.
 */
const DIALOGS: readonly {
  readonly in: string;
  readonly decided: `covered: ${string}` | `always asks: ${string}`;
  /** How many that file draws, when more than one. */
  readonly count?: number;
}[] = [
  {
    in: "shell/confirm-site-wide.tsx",
    decided: "covered: each site-wide action says if it's skippable",
  },
  { in: "media/MediaPanel.tsx", decided: "covered: Media's Delete for an image or file in use" },
  { in: "site/PagesPanel.tsx", decided: "covered: Delete Blog" },
  {
    in: "versions/VersionHistoryPanel.tsx",
    decided: "covered: Restore Version; its Delete always asks, as Undo can't bring a version back",
  },
  { in: "ai/MediaRequestDialog.tsx", decided: "always asks: an AI app's question (UA-2)" },
  {
    in: "ai-apps/AiAppsDialog.tsx",
    decided: "always asks: removing an AI app isn't a change to the site",
  },
  {
    in: "assistant/ModelSection.tsx",
    decided: "always asks: a model's price and what it keeps are the person's to agree to",
    count: 2,
  },
  {
    in: "code-trust/KeepCodeDialog.tsx",
    decided: "always asks: whose code to run is the person's to say, and Undo doesn't take it back",
  },
  { in: "publish/PublishDialog.tsx", decided: "always asks: a destination removed isn't undone" },
  {
    in: "publish/PublishOutcomeDialogs.tsx",
    decided: "always asks: what's on the web host is replaced, which Undo can't bring back",
  },
  { in: "shell/Diagnostics.tsx", decided: "always asks: cleared reports aren't undone" },
  {
    in: "site-check/bundle.tsx",
    decided: "always asks: the file's licence is the person's to check before it's downloaded",
  },
  {
    in: "start/register-open-recent.tsx",
    decided: "always asks: a cleared recent list isn't undone",
  },
  {
    in: "theme/OwnThemeDialogs.tsx",
    decided: "always asks: a deleted theme of your own isn't undone",
  },
];

/** The renderer's own sources, as text: not its tests, stories or test helpers. */
const SOURCES = import.meta.glob<string>(
  ["../**/*.{ts,tsx}", "!../**/*.test.{ts,tsx}", "!../**/*.stories.tsx", "!../**/*test-helper*"],
  { query: "?raw", import: "default", eager: true },
);

/** Each source's path under the renderer, and its text. */
const sources = Object.entries(SOURCES).map(([path, text]) => ({
  // Its own folder's files come as "./name", the others as "../folder/name".
  path: path.startsWith("./") ? `editor/${path.slice(2)}` : path.replace(/^\.\.\//, ""),
  text,
}));

/** How many times `pattern` matches in each source, by its path, leaving out none. */
function countsOf(pattern: RegExp): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const { path, text } of sources) {
    const found = text.match(pattern)?.length ?? 0;
    if (found > 0) counts[path] = found;
  }
  return counts;
}

/** The listed questions with `reaches`, counted by the file that asks them. */
function listed(reaches: readonly Reach[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const each of COVERED.filter(({ reach }) => reaches.includes(reach))) {
    counts[each.in] = (counts[each.in] ?? 0) + (each.count ?? 1);
  }
  return counts;
}

/** A call that skips a panel's own question, with what it passes, up to its end. */
const OWN_SKIP = /(?:askFirst\.skip|skippedAnnouncement)\([^;]*/g;

describe("the questions Ask before changes… covers (#2543)", () => {
  it("lists every site-wide question that can be skipped, each saying the pages it reached", () => {
    expect(countsOf(/skippable: true/g)).toEqual(listed(["pages"]));
  });

  it("lists every panel's own question that can be skipped, with a line of its own or none on purpose", () => {
    const own = sources.filter(({ path }) => path !== "editor/ask-first.ts");
    const calls = own.flatMap(({ path, text }) =>
      [...text.matchAll(OWN_SKIP)].map(([call]) => ({
        path,
        reach: (call.includes("LABEL_ONLY") ? "label only" : "line") satisfies Reach,
      })),
    );
    const counted = (reach: Reach) => {
      const counts: Record<string, number> = {};
      for (const call of calls.filter((each) => each.reach === reach)) {
        counts[call.path] = (counts[call.path] ?? 0) + 1;
      }
      return counts;
    };
    expect(counted("line")).toEqual(listed(["line"]));
    expect(counted("label only")).toEqual(listed(["label only"]));
  });

  it("lists every ConfirmDialog, each covered or always asking, and why", () => {
    const decided: Record<string, number> = {};
    for (const each of DIALOGS) decided[each.in] = each.count ?? 1;
    expect(countsOf(/<ConfirmDialog[\s>]/g)).toEqual(decided);
  });
});
