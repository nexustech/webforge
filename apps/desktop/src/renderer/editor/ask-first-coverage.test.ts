import { describe, expect, it } from "vitest";

// Every question Ask before changes that reach beyond this page covers (#2543), where it's asked,
// and what its notice says after its step's label: the pages it reached ("pages", the site-wide
// question's own line in the past), a line of its own in the past ("line"), or nothing, chosen on
// purpose ("label only", `LABEL_ONLY`). A question made skippable, or skipped, that isn't listed
// here fails, so each new one decides what its notice says.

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
});
