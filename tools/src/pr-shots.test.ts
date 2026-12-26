import { resolve } from "node:path";
import type { Git } from "@webforge/tools/lib/git";
import { describe, expect, it } from "vitest";
import { type Io, parseArgs, publish, type Request } from "./pr-shots.js";

const OLD = "a".repeat(40);
const THEIRS = "b".repeat(40);
const NEW = "c".repeat(40);
const AGAIN = "d".repeat(40);
const ORIGIN = "https://github.com/nexustech/webforge.git";

const REQUEST: Request = {
  pr: 2142,
  files: [
    { path: "/shots/before.png", name: "before.png" },
    { path: "/shots/after dark.png", name: "after dark.png" },
  ],
};

interface Call {
  args: readonly string[];
  env?: Readonly<Record<string, string>>;
}

/**
 * A fake git: `ls-remote` answers from `remote` in turn (the last one repeated), `commit-tree` from
 * `commits` in turn, and `push` fails while `pushFails` says so. Every call is recorded.
 */
function fakeIo(options: {
  remote: (string | undefined)[];
  commits: string[];
  pushFails?: (call: number) => boolean;
}): { io: Io; calls: Call[]; disposed: number[] } {
  const calls: Call[] = [];
  const disposed: number[] = [];
  let lsRemote = 0;
  let commitTree = 0;
  let push = 0;
  let index = 0;
  const git: Git = (args, env) => {
    calls.push(env === undefined ? { args } : { args, env });
    switch (args[0]) {
      case "remote":
        return `${ORIGIN}\n`;
      case "ls-remote": {
        const sha = options.remote[Math.min(lsRemote++, options.remote.length - 1)];
        return sha === undefined ? "" : `${sha}\trefs/pr-screenshots/2142\n`;
      }
      case "hash-object":
        return `${(String(args.at(-1)).includes("after") ? "2" : "1").repeat(40)}\n`;
      case "write-tree":
        return "e".repeat(40);
      case "commit-tree":
        return `${options.commits[commitTree++]}\n`;
      case "push":
        if (options.pushFails?.(push++) === true) throw new Error("! [rejected] (fetch first)");
        return "";
      default:
        return "";
    }
  };
  return {
    io: {
      git,
      // origin's repository, by its URL: gh's default could be another (a fork's parent).
      gh: (args) =>
        args.join(" ") === `repo view ${ORIGIN} --json nameWithOwner --jq .nameWithOwner`
          ? "nexustech/webforge\n"
          : "someone/else\n",
      indexFile: () => {
        const at = index++;
        return { path: `/tmp/index-${at}`, dispose: () => disposed.push(at) };
      },
    },
    calls,
    disposed,
  };
}

describe("parseArgs", () => {
  const exists = (path: string) => !path.endsWith("missing.png");

  it("takes the PR number and resolves each file from where pnpm was run", () => {
    expect(parseArgs(["2142", "a.png", "shots/b.JPG", "c.webp"], "/work", exists)).toEqual({
      pr: 2142,
      files: [
        { path: resolve("/work", "a.png"), name: "a.png" },
        { path: resolve("/work", "shots/b.JPG"), name: "b.JPG" },
        { path: resolve("/work", "c.webp"), name: "c.webp" },
      ],
    });
  });

  it.each([[[]], [["2142"]], [["0", "a.png"]], [["#2142", "a.png"]], [["21.5", "a.png"]]])(
    "gives the usage for %j",
    (args) => {
      expect(parseArgs(args, "/work", exists)).toBe("Usage: pnpm pr-shots <PR number> <file>…");
    },
  );

  it("refuses a file that isn't an image, one that's missing, and two of the same name", () => {
    expect(parseArgs(["1", "notes.txt"], "/work", exists)).toBe(
      "notes.txt isn't a PNG, JPEG or WebP file.",
    );
    expect(parseArgs(["1", "missing.png"], "/work", exists)).toBe("missing.png doesn't exist.");
    expect(parseArgs(["1", "dark/a.png", "light/a.png"], "/work", exists)).toBe(
      "Two files are named a.png: each needs a name of its own.",
    );
  });
});

describe("publish", () => {
  it("makes a first commit in its own index, pushes it and links each file by its SHA", () => {
    const { io, calls, disposed } = fakeIo({ remote: [undefined], commits: [NEW] });
    expect(publish(io, REQUEST)).toBe(
      [
        `![before.png](https://github.com/nexustech/webforge/blob/${NEW}/2142/before.png?raw=true)`,
        `![after dark.png](https://github.com/nexustech/webforge/blob/${NEW}/2142/after%20dark.png?raw=true)`,
      ].join("\n"),
    );
    const index = { GIT_INDEX_FILE: "/tmp/index-0" };
    expect(calls).toEqual([
      { args: ["remote", "get-url", "origin"] },
      { args: ["ls-remote", "origin", "refs/pr-screenshots/2142"] },
      { args: ["read-tree", "--empty"], env: index },
      { args: ["hash-object", "-w", "--", "/shots/before.png"] },
      {
        args: ["update-index", "--add", "--cacheinfo", `100644,${"1".repeat(40)},2142/before.png`],
        env: index,
      },
      { args: ["hash-object", "-w", "--", "/shots/after dark.png"] },
      {
        args: [
          "update-index",
          "--add",
          "--cacheinfo",
          `100644,${"2".repeat(40)},2142/after dark.png`,
        ],
        env: index,
      },
      { args: ["write-tree"], env: index },
      { args: ["commit-tree", "e".repeat(40), "-m", "Screenshots for pull request 2142"] },
      { args: ["push", "origin", `${NEW}:refs/pr-screenshots/2142`] },
    ]);
    expect(disposed).toEqual([0]);
  });

  it("adds to the PR's commit when it has one, never forcing the push", () => {
    const { io, calls } = fakeIo({ remote: [OLD], commits: [NEW] });
    publish(io, REQUEST);
    expect(calls.map((call) => call.args)).toContainEqual([
      "fetch",
      "--no-tags",
      "origin",
      "refs/pr-screenshots/2142",
    ]);
    expect(calls).toContainEqual({
      args: ["read-tree", OLD],
      env: { GIT_INDEX_FILE: "/tmp/index-0" },
    });
    expect(calls).toContainEqual({
      args: ["commit-tree", "e".repeat(40), "-p", OLD, "-m", "Screenshots for pull request 2142"],
    });
    for (const call of calls.filter((each) => each.args[0] === "push"))
      expect(call.args.join(" ")).not.toMatch(/--force|\+/);
  });

  it("builds again, once, on a push that landed first", () => {
    const { io, calls, disposed } = fakeIo({
      remote: [OLD, THEIRS],
      commits: [NEW, AGAIN],
      pushFails: (at) => at === 0,
    });
    expect(publish(io, REQUEST)).toContain(`/blob/${AGAIN}/2142/before.png?raw=true`);
    expect(calls).toContainEqual({
      args: [
        "commit-tree",
        "e".repeat(40),
        "-p",
        THEIRS,
        "-m",
        "Screenshots for pull request 2142",
      ],
    });
    expect(calls.filter((call) => call.args[0] === "push").map((call) => call.args[2])).toEqual([
      `${NEW}:refs/pr-screenshots/2142`,
      `${AGAIN}:refs/pr-screenshots/2142`,
    ]);
    expect(disposed).toEqual([0, 1]);
  });

  it("stops when the second push fails too", () => {
    const { io } = fakeIo({
      remote: [undefined, THEIRS],
      commits: [NEW, AGAIN],
      pushFails: () => true,
    });
    expect(() => publish(io, REQUEST)).toThrow("[rejected]");
  });

  it("stops at once when the push fails for another reason", () => {
    const { io, calls } = fakeIo({ remote: [OLD], commits: [NEW], pushFails: () => true });
    expect(() => publish(io, REQUEST)).toThrow("[rejected]");
    expect(calls.filter((call) => call.args[0] === "commit-tree")).toHaveLength(1);
  });

  it("removes its index even when git fails", () => {
    const { io, disposed } = fakeIo({ remote: [undefined], commits: ["not a sha"] });
    expect(() => publish(io, REQUEST)).toThrow();
    expect(disposed).toEqual([0]);
  });

  it("pushes nothing when it can't name the repository for the links", () => {
    const { io, calls } = fakeIo({ remote: [undefined], commits: [NEW] });
    const noRepo: Io = {
      ...io,
      gh: () => {
        throw new Error("no GitHub remote");
      },
    };
    expect(() => publish(noRepo, REQUEST)).toThrow("no GitHub remote");
    expect(calls).toEqual([{ args: ["remote", "get-url", "origin"] }]);
  });

  it("pushes nothing when gh's answer isn't a repository's name", () => {
    const { io, calls } = fakeIo({ remote: [undefined], commits: [NEW] });
    expect(() => publish({ ...io, gh: () => "\n" }, REQUEST)).toThrow();
    expect(calls.map((call) => call.args[0])).toEqual(["remote"]);
  });

  it("leaves brackets out of an image's text", () => {
    const { io } = fakeIo({ remote: [undefined], commits: [NEW] });
    expect(publish(io, { pr: 1, files: [{ path: "/a[1].png", name: "a[1].png" }] })).toBe(
      `![a1.png](https://github.com/nexustech/webforge/blob/${NEW}/1/a%5B1%5D.png?raw=true)`,
    );
  });

  it("encodes parentheses in a link, which would otherwise end it", () => {
    const { io } = fakeIo({ remote: [undefined], commits: [NEW] });
    expect(publish(io, { pr: 1, files: [{ path: "/after).png", name: "after).png" }] })).toBe(
      `![after).png](https://github.com/nexustech/webforge/blob/${NEW}/1/after%29.png?raw=true)`,
    );
  });
});
