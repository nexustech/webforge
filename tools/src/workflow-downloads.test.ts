import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// A check-out that stands still is given up and tried again only where git is told when to give up
// (#3063): actions/checkout tries again when git fails, and a stalled git never fails by itself.

const folder = fileURLToPath(new URL("../../.github/workflows/", import.meta.url));
const workflows = readdirSync(folder)
  .filter((name) => /\.ya?ml$/.test(name))
  .map((name) => ({ name, text: readFileSync(`${folder}${name}`, "utf8") }));

/** The workflow's own `env`, which every job and step of it gets. */
const envOf = (text: string) => /\nenv:\n((?: {2}.*\n)+)/.exec(text)?.[1] ?? "";

describe("a workflow that checks out the code (#3063)", () => {
  const checkingOut = workflows.filter(({ text }) => text.includes("uses: actions/checkout@"));

  it("is found, whatever its name", () => {
    expect(checkingOut.map(({ name }) => name)).toEqual(
      expect.arrayContaining(["awaiting-review.yml", "ci.yml", "merge-queue.yml", "release.yml"]),
    );
  });

  it.each(checkingOut)("gives up a download that stands still for a minute: $name", ({ text }) => {
    expect(envOf(text)).toBe(
      '  GIT_HTTP_LOW_SPEED_LIMIT: "1000"\n  GIT_HTTP_LOW_SPEED_TIME: "60"\n',
    );
    // Nor does a job or a step give it other values.
    expect(text.match(/GIT_HTTP_LOW_SPEED_\w+:/g)).toHaveLength(2);
  });
});

describe("a file a workflow downloads with curl (#3063)", () => {
  const downloads = workflows.flatMap(({ name, text }) =>
    text
      .split("\n")
      .filter((line) => /^\s*curl /.test(line))
      .map((line) => ({ name, line: line.trim() })),
  );

  it("is given up once it stands still for a minute, and tried again", () => {
    expect(downloads).not.toEqual([]);
    for (const { line } of downloads) {
      expect(line).toContain(" --speed-limit 1000 --speed-time 60 ");
      expect(line).toMatch(/ --retry \d/);
    }
  });
});
