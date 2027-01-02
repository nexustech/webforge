import { COMPONENT_SOURCE_MAX } from "@webforge/model";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeWorker } from "../fake-worker.test-helper.js";
import { loggedLines, MARKER } from "../log-capture.test-helper.js";
import { COMPONENT_TYPE_CHECK } from "../text-process.js";
import { createTypeCheck } from "./type-check.js";

// The type check's process (#2167), with a stand-in for it: when it starts and ends, and what's
// tried again. What `text-process.ts` does for the compiler too is in component-compiler.test.ts.

type Fake = ReturnType<typeof fakeWorker>;

/** A check whose process answers at once, but for a source that's to `hang`. */
function setUp() {
  const workers: Fake[] = [];
  const names: string[] = [];
  const sent: string[] = [];
  const hangs = new Set<string>();
  const onCrash = vi.fn();
  const types = createTypeCheck((name) => {
    names.push(name);
    const fake = fakeWorker();
    workers.push(fake);
    const { postMessage } = fake.worker;
    fake.worker.postMessage = (message) => {
      postMessage(message);
      const { id, job } = message as { id: number; job: { source: string } };
      if (job.source !== "") sent.push(job.source);
      if (hangs.has(job.source)) return;
      const found = job.source === "" ? [] : [{ code: "type-unknown", name: job.source }];
      queueMicrotask(() => fake.answer({ id, type: "types-checked", found, inDescription: [] }));
    };
    return fake.worker;
  }, onCrash);
  const ask = (source: string, stopped = new AbortController().signal) =>
    types.check(source, stopped);
  return { types, ask, workers, names, sent, hangs, onCrash };
}

const says = (name: string) => ({ found: [{ code: "type-unknown", name }], inDescription: [] });
const killed = ({ worker }: Fake) => vi.mocked(worker.kill).mock.calls.length > 0;

let logged: string[];
beforeEach(() => {
  vi.useFakeTimers();
  logged = loggedLines();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("createTypeCheck (#2167)", () => {
  it("starts its process as the code view opens, and ends it as it closes", async () => {
    const { types, ask, workers, names } = setUp();
    expect(workers).toHaveLength(0);
    types.open();
    expect(names).toEqual([COMPONENT_TYPE_CHECK]);
    expect(await ask("a")).toEqual(says("a"));
    expect(workers).toHaveLength(1);
    types.close();
    expect(workers.map(killed)).toEqual([true]);
  });

  it("ends one nobody asks anything of", async () => {
    const { types, workers } = setUp();
    types.open();
    await vi.advanceTimersByTimeAsync(119_000);
    expect(workers.map(killed)).toEqual([false]);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(workers.map(killed)).toEqual([true]);
  });

  it("checks the same code once while the site is open", async () => {
    const { types, ask, sent } = setUp();
    await ask("a");
    types.close();
    expect(await ask("a")).toEqual(says("a"));
    expect(sent).toEqual(["a"]);
    types.forget();
    await ask("a");
    expect(sent).toEqual(["a", "a"]);
  });

  it("never tries one that hung again until it changes, and says nothing of it in the log", async () => {
    const { ask, workers, sent, hangs } = setUp();
    hangs.add(MARKER);
    const hung = ask(MARKER);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(await hung).toBeUndefined();
    expect(workers.map(killed)).toEqual([true]);
    expect(await ask(MARKER)).toBeUndefined();
    expect(sent).toEqual([MARKER]);
    expect(await ask("changed")).toEqual(says("changed"));
    expect(logged.join("\n")).toContain("could not check the types");
    expect(logged.join("\n")).not.toContain(MARKER);
  });

  it("remembers one that hung though whoever asked has given up on it", async () => {
    const { ask, sent, hangs } = setUp();
    hangs.add("a");
    const cancel = new AbortController();
    const hung = ask("a", cancel.signal);
    await vi.advanceTimersByTimeAsync(10);
    cancel.abort();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(await hung).toBeUndefined();
    expect(await ask("a")).toBeUndefined();
    expect(sent).toEqual(["a"]);
  });

  it("never tries one that filled its memory again either", async () => {
    const { ask, workers, sent, hangs, onCrash } = setUp();
    hangs.add("a");
    const filled = ask("a");
    await vi.advanceTimersByTimeAsync(10);
    workers[0]?.exit(1);
    expect(await filled).toBeUndefined();
    expect(await ask("a")).toBeUndefined();
    expect(sent).toEqual(["a"]);
    // Its own doing: no crash of Webforge's.
    expect(onCrash).not.toHaveBeenCalled();
  });

  it("ends an older check two seconds after a newer text, and can check it again", async () => {
    const { ask, workers, sent, hangs } = setUp();
    hangs.add("old");
    const old = ask("old");
    await vi.advanceTimersByTimeAsync(10);
    const newer = ask("newer");
    await vi.advanceTimersByTimeAsync(1_500);
    // Typing on gives the older no more time, and only the last of them is checked.
    const newest = ask("newest");
    expect(await newer).toBeUndefined();
    expect(workers.map(killed)).toEqual([false]);
    await vi.advanceTimersByTimeAsync(600);
    expect(await old).toBeUndefined();
    expect(await newest).toEqual(says("newest"));
    expect(sent).toEqual(["old", "newest"]);
    // Nothing went wrong.
    expect(logged).toEqual([]);

    hangs.clear();
    expect(await ask("old")).toEqual(says("old"));
  });

  it("never ends a process that's still starting for a newer text, which is then checked", async () => {
    const { ask, workers, hangs, sent } = setUp();
    hangs.add("");
    const old = ask("old");
    await vi.advanceTimersByTimeAsync(10);
    const newer = ask("newer");
    await vi.advanceTimersByTimeAsync(5_000);
    expect(workers.map(killed)).toEqual([false]);
    hangs.clear();
    const id = workers[0]?.jobs.at(-1)?.id;
    workers[0]?.answer({ id, type: "types-checked", found: [], inDescription: [] });
    expect(await Promise.all([old, newer])).toEqual([undefined, says("newer")]);
    expect(sent).toEqual(["newer"]);
    expect(workers).toHaveLength(1);
  });

  it("gives a newer text the process as it is, once the older one is done", async () => {
    const { ask, workers, hangs } = setUp();
    hangs.add("old");
    const old = ask("old");
    await vi.advanceTimersByTimeAsync(10);
    const newer = ask("newer");
    await vi.advanceTimersByTimeAsync(1_000);
    const id = workers[0]?.jobs.at(-1)?.id;
    workers[0]?.answer({ id, type: "types-checked", found: [], inDescription: [] });
    expect(await old).toEqual({ found: [], inDescription: [] });
    expect(await newer).toEqual(says("newer"));
    await vi.advanceTimersByTimeAsync(5_000);
    expect(workers.map(killed)).toEqual([false]);
  });

  it("lets a check go on when its own text is typed back", async () => {
    const { ask, workers, hangs, sent } = setUp();
    hangs.add("a");
    const first = ask("a");
    await vi.advanceTimersByTimeAsync(10);
    const between = ask("b");
    const again = ask("a");
    expect(await between).toBeUndefined();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(workers.map(killed)).toEqual([false]);
    const id = workers[0]?.jobs.at(-1)?.id;
    workers[0]?.answer({ id, type: "types-checked", found: [], inDescription: [] });
    expect(await Promise.all([first, again])).toEqual([
      { found: [], inDescription: [] },
      { found: [], inDescription: [] },
    ]);
    expect(sent).toEqual(["a"]);
  });

  it("answers each of two asks of one text, while an older one is checked", async () => {
    const { ask, hangs, sent } = setUp();
    hangs.add("old");
    void ask("old");
    await vi.advanceTimersByTimeAsync(10);
    const both = [ask("a"), ask("a")];
    await vi.advanceTimersByTimeAsync(2_100);
    expect(await Promise.all(both)).toEqual([says("a"), says("a")]);
    expect(sent).toEqual(["old", "a"]);
  });

  it("checks a text asked about again in the moment it was given up on", async () => {
    const { ask, hangs } = setUp();
    hangs.add("old");
    void ask("old");
    await vi.advanceTimersByTimeAsync(10);
    const cancel = new AbortController();
    const first = ask("a", cancel.signal);
    cancel.abort();
    const second = ask("a");
    await vi.advanceTimersByTimeAsync(2_100);
    expect(await first).toBeUndefined();
    expect(await second).toEqual(says("a"));
  });

  it("starts nothing for one waiting as the code view closes", async () => {
    const { types, ask, workers, hangs } = setUp();
    hangs.add("a");
    const both = [ask("a"), ask("b")];
    await vi.advanceTimersByTimeAsync(10);
    types.close();
    expect(await Promise.all(both)).toEqual([undefined, undefined]);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(workers).toHaveLength(1);
  });

  it("sends nothing that's too long, or no longer wanted", async () => {
    const { ask, workers } = setUp();
    expect(await ask("a".repeat(COMPONENT_SOURCE_MAX + 1))).toBeUndefined();
    expect(await ask("a", AbortSignal.abort())).toBeUndefined();
    expect(workers).toHaveLength(0);
  });

  it("says nothing of code TypeScript can't read", async () => {
    const { ask, workers, hangs } = setUp();
    hangs.add("a");
    const asked = ask("a");
    await vi.advanceTimersByTimeAsync(10);
    workers[0]?.answer({ id: workers[0].jobs.at(-1)?.id, type: "types-unread" });
    expect(await asked).toBeUndefined();
  });

  it("isn't tried for a minute after it couldn't start", async () => {
    const { types, ask, workers, hangs } = setUp();
    hangs.add("");
    const asked = ask("a");
    await vi.advanceTimersByTimeAsync(40_000);
    expect(await asked).toBeUndefined();
    const tries = workers.length;
    types.open();
    expect(await ask("b")).toBeUndefined();
    expect(workers).toHaveLength(tries);
    hangs.clear();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await ask("b")).toEqual(says("b"));
  });

  it("reports a process that ends with nothing to do", async () => {
    const { ask, workers, onCrash } = setUp();
    await ask("a");
    workers[0]?.exit(5);
    expect(onCrash).toHaveBeenCalledExactlyOnceWith(5);
  });
});
