import { COMPONENT_SOURCE_MAX } from "@webforge/model";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  COMPONENT_COMPILER,
  componentCompilerFeature,
  createComponentCompiler,
} from "./component-compiler.js";
import { fakeWorker } from "./fake-worker.test-helper.js";
import { loggedLines, MARKER } from "./log-capture.test-helper.js";

type Fake = ReturnType<typeof fakeWorker>;

/** What the compiler answers: every source compiles to itself, unless `onSource` does otherwise. */
function setUp(onSource: (source: string, worker: Fake, id: number) => boolean = () => false) {
  const workers: Fake[] = [];
  /** The sources sent, without the empty ones that ask whether the process has started. */
  const sent: string[] = [];
  const onCrash = vi.fn();
  const names: string[] = [];
  const compiler = createComponentCompiler((serviceName) => {
    names.push(serviceName);
    const fake = fakeWorker();
    workers.push(fake);
    const { postMessage } = fake.worker;
    fake.worker.postMessage = (message) => {
      postMessage(message);
      const { id, job } = message as { id: number; job: { source: string } };
      if (job.source !== "") sent.push(job.source);
      if (onSource(job.source, fake, id)) return;
      queueMicrotask(() => fake.answer({ id, type: "component-compiled", code: job.source }));
    };
    return fake.worker;
  }, onCrash);
  return { compiler, workers, names, sent, onCrash };
}

const compiled = (code: string) => ({ type: "component-compiled", code });
const failed = (reason: string) => ({ type: "component-failed", reason });

let logged: string[];
beforeEach(() => {
  vi.useFakeTimers();
  logged = loggedLines();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("createComponentCompiler (6.22)", () => {
  it("starts the process under the name the crash handlers know it by", async () => {
    const { compiler, names } = setUp();
    await compiler.compile("a");
    expect(names).toEqual([COMPONENT_COMPILER]);
  });

  it("compiles each source once, starting the process at the first", async () => {
    const { compiler, workers, sent } = setUp();
    expect(workers).toHaveLength(0);

    expect(await compiler.compile("a")).toEqual(compiled("a"));
    expect(await compiler.compile("a")).toEqual(compiled("a"));
    expect(await compiler.compile("b")).toEqual(compiled("b"));

    expect(sent).toEqual(["a", "b"]);
    expect(workers).toHaveLength(1);
  });

  it("shares one compile between two asks at once", async () => {
    const { compiler, sent } = setUp();

    const both = await Promise.all([compiler.compile("a"), compiler.compile("a")]);

    expect(both).toEqual([compiled("a"), compiled("a")]);
    expect(sent).toEqual(["a"]);
  });

  it("keeps a refusal", async () => {
    const refusal = { type: "component-refused", refusals: [{ reason: "syntax", line: 2 }] };
    const { compiler, sent } = setUp((source, worker, id) => {
      if (source === "") return false;
      queueMicrotask(() => worker.answer({ id, ...refusal }));
      return true;
    });

    expect(await compiler.compile("a")).toEqual(refusal);
    expect(await compiler.compile("a")).toEqual(refusal);

    expect(sent).toEqual(["a"]);
  });

  it("refuses a source over the cap itself, starting nothing", async () => {
    const { compiler, workers } = setUp();

    expect(await compiler.compile("a".repeat(COMPONENT_SOURCE_MAX + 1))).toEqual({
      type: "component-refused",
      refusals: [{ reason: "too-long" }],
    });
    expect(workers).toHaveLength(0);
  });

  it("stops a hung compile after 5 s, tries it once more when asked, then remembers it", async () => {
    const { compiler, workers, sent, onCrash } = setUp((source) => source.startsWith("hung"));

    for (const first of [true, false]) {
      const asked = compiler.compile("hung");
      await vi.advanceTimersByTimeAsync(4_999);
      expect(workers.at(-1)?.worker.kill).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(await asked).toEqual({ ...failed("timeout"), ...(first ? { again: true } : {}) });
      expect(workers.at(-1)?.worker.kill).toHaveBeenCalledOnce();
      // The process goes a little later: Webforge stopped it, so it's no crash.
      workers.at(-1)?.exit(0);
    }
    expect(await compiler.compile("hung")).toEqual(failed("timeout"));
    expect(sent).toEqual(["hung", "hung"]);

    // One character changed is another source.
    const changed = compiler.compile("hung!");
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await changed).toEqual({ ...failed("timeout"), again: true });
    expect(sent).toHaveLength(3);
    expect(onCrash).not.toHaveBeenCalled();
  });

  it("compiles one that failed again in a new process when asked for afresh", async () => {
    let hangs = true;
    const { compiler, workers, sent } = setUp((source) => source === "slow" && hangs);
    for (let time = 0; time < 2; time += 1) {
      const asked = compiler.compile("slow");
      await vi.advanceTimersByTimeAsync(5_000);
      await asked;
    }
    expect(await compiler.compile("slow")).toEqual(failed("timeout"));
    await compiler.compile("other");
    const before = workers.length;
    hangs = false;

    expect(await compiler.compile("slow", { afresh: true })).toEqual(compiled("slow"));
    expect(workers).toHaveLength(before + 1);
    // Kept from there, whoever asks.
    expect(await compiler.compile("slow", { afresh: true })).toEqual(compiled("slow"));
    expect(await compiler.compile("slow")).toEqual(compiled("slow"));
    expect(sent).toEqual(["slow", "slow", "other", "slow"]);
  });

  it("starts the process afresh within the minute of one that couldn't", async () => {
    let starts = false;
    const { compiler } = setUp(() => !starts);
    const asked = compiler.compile("a");
    await vi.advanceTimersByTimeAsync(15_000);
    await asked;
    starts = true;
    expect(await compiler.compile("a")).toEqual(failed("start"));
    expect(await compiler.compile("a", { afresh: true })).toEqual(compiled("a"));
  });

  it("answers `memory` for the source that ended the process, and compiles the two behind it", async () => {
    const { compiler, workers, sent, onCrash } = setUp((source, worker) => {
      if (source !== "huge") return false;
      queueMicrotask(() => worker.exit(134));
      return true;
    });

    const answers = await Promise.all(["huge", "b", "c"].map((each) => compiler.compile(each)));

    expect(answers).toEqual([{ ...failed("memory"), again: true }, compiled("b"), compiled("c")]);
    expect(sent).toEqual(["huge", "b", "c"]);
    expect(workers).toHaveLength(2);
    expect(onCrash).not.toHaveBeenCalled();
  });

  it("logs why a compile failed, never the source", async () => {
    const { compiler } = setUp((source, worker) => {
      if (source !== MARKER) return false;
      queueMicrotask(() => worker.exit(134));
      return true;
    });

    await compiler.compile(MARKER);

    expect(logged).toHaveLength(1);
    expect(logged[0]).toContain("memory");
    expect(logged[0]).not.toContain(MARKER);
  });

  it("reports an exit while nothing is compiling, and compiles the next in a new process", async () => {
    const { compiler, workers, onCrash } = setUp();
    await compiler.compile("a");

    workers[0]?.exit(134);

    expect(onCrash).toHaveBeenCalledExactlyOnceWith(134);
    expect(await compiler.compile("b")).toEqual(compiled("b"));
    expect(workers).toHaveLength(2);
  });

  it("gives the process 15 s to start, then answers `start` for a minute without another", async () => {
    let starts = false;
    const { compiler, workers, sent } = setUp(() => !starts);

    const asked = compiler.compile("a");
    await vi.advanceTimersByTimeAsync(15_000);
    expect(await asked).toEqual(failed("start"));
    expect(await compiler.compile("a")).toEqual(failed("start"));
    expect(workers).toHaveLength(1);

    // Never the source's fault: it's tried as if for the first time.
    starts = true;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await compiler.compile("a")).toEqual(compiled("a"));
    expect(sent).toEqual(["a"]);
  });

  it.each([
    ["exits", (worker: Fake) => worker.exit(1)],
    ["says what it shouldn't", (worker: Fake) => worker.send({ what: "is this" })],
  ])("compiles in a new process when the running one %s before it's sent", async (_, goWrong) => {
    let wrong = false;
    const { compiler, workers, sent } = setUp((source, worker) => {
      if (source !== "" || !wrong) return false;
      wrong = false;
      queueMicrotask(() => goWrong(worker));
      return true;
    });
    await compiler.compile("a");
    wrong = true;

    expect(await compiler.compile("b")).toEqual(compiled("b"));
    expect(await compiler.compile("c")).toEqual(compiled("c"));

    expect(workers).toHaveLength(2);
    expect(sent).toEqual(["a", "b", "c"]);
  });

  it("sends a source again when it was the process that went wrong, and once only", async () => {
    let wrong = 1;
    const { compiler, sent } = setUp((source, worker) => {
      if (source === "" || wrong === 0) return false;
      wrong -= 1;
      queueMicrotask(() => worker.send({ what: "is this" }));
      return true;
    });

    expect(await compiler.compile("a")).toEqual(compiled("a"));
    expect(sent).toEqual(["a", "a"]);

    wrong = 2;
    expect(await compiler.compile("b")).toEqual(failed("worker"));
    // Nor is it remembered against the source.
    expect(await compiler.compile("b")).toEqual(compiled("b"));
  });

  it("stops the process after two minutes without a compile; one asked for then isn't lost", async () => {
    const { compiler, workers, onCrash } = setUp();
    await compiler.compile("a");
    await vi.advanceTimersByTimeAsync(100_000);
    await compiler.compile("b");

    await vi.advanceTimersByTimeAsync(119_999);
    expect(workers[0]?.worker.kill).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(workers[0]?.worker.kill).toHaveBeenCalledOnce();

    // Asked for while the process is still on its way out.
    const asked = compiler.compile("c");
    workers[0]?.exit(0);
    expect(await asked).toEqual(compiled("c"));
    expect(workers).toHaveLength(2);
    expect(onCrash).not.toHaveBeenCalled();
  });

  it("doesn't count the time a slow compile takes as idle", async () => {
    const { compiler, workers } = setUp((source) => source === "hung");
    await compiler.compile("a");
    await vi.advanceTimersByTimeAsync(118_000);

    const asked = compiler.compile("hung");
    await vi.advanceTimersByTimeAsync(4_000);

    expect(workers[0]?.worker.kill).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await asked).toMatchObject(failed("timeout"));
  });

  it("forgets everything as the site closes, and ends what was under way or waiting", async () => {
    const { compiler, workers, sent } = setUp((source) => source === "hung");
    const { site } = componentCompilerFeature(compiler);
    await compiler.compile("a");
    const asked = [compiler.compile("hung"), compiler.compile("waiting")];
    await vi.advanceTimersByTimeAsync(0);

    site?.closed?.();

    expect(await Promise.all(asked)).toEqual([failed("worker"), failed("worker")]);
    expect(workers[0]?.worker.kill).toHaveBeenCalledOnce();
    // The next site's own: compiled again, though its source is the same.
    expect(await compiler.compile("a")).toEqual(compiled("a"));
    expect(sent).toEqual(["a", "hung", "a"]);
  });
});
