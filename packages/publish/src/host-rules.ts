import { OLD_RULES_COPY, RULES_COPY } from "./codes.js";
import { HTACCESS_BEGIN, HTACCESS_FILE, withRedirectRules } from "./htaccess.js";
import { PublishError, type PublishEvent } from "./publisher.js";
import type { RemoteFiles } from "./remote-files.js";

// The host's `.htaccess`, which has its owner's rules, such as a password (#3197, #3249): never
// removed to make room, never replaced unread, and never left part-written with no whole copy.

/** The host kept its `.htaccess` as it was. */
const rulesRefused = (cause?: unknown) =>
  new PublishError("rules-refused", "The host refused the change to its .htaccess", { cause });

/** `.htaccess` may hold part of what was written; the copy at `path` holds all of it. */
const rulesUnfinished = (cause: unknown, path = RULES_COPY) =>
  new PublishError("rules-unfinished", "The host's .htaccess may be part-written", {
    cause,
    oldCopy: path === OLD_RULES_COPY,
  });

const isSame = (a: Uint8Array, b: Uint8Array) => Buffer.compare(a, b) === 0;

/** `data` as text; `undefined` when it isn't, as of a file cut inside a letter. */
function textOf(data: Uint8Array): string | undefined {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(data);
  } catch {
    return undefined;
  }
}

/**
 * What a copy left on the host is: `cut` short as it was sent, `ours` with nothing in it but
 * Webforge's own lines, or `owners`, whole with rules of the host's owner.
 */
function copyKind(copy: Uint8Array): "cut" | "ours" | "owners" {
  const text = textOf(copy);
  if (text === undefined || HTACCESS_BEGIN.startsWith(text)) return "cut";
  const without = withRedirectRules(text, undefined);
  if (without === null) return "ours";
  // A block whose end is missing is kept as it is, and Webforge never sends one.
  return without === text && text.includes(HTACCESS_BEGIN) ? "cut" : "owners";
}

/**
 * What to do about `.htaccess` (`current`, `undefined` when it's known to be missing) and a whole or
 * cut `copy` beside it. A write in place leaves a strict start of the copy, or nothing: then it's
 * put back from the copy, `owners` when the owner had rules in it. Anything else is left as it is.
 * With only Webforge's own lines in the copy and none in the file, there's nothing to put back.
 */
export function mendFrom(
  current: Uint8Array | undefined,
  copy: Uint8Array,
): "keep" | "ours" | "owners" {
  const start = current ?? new Uint8Array();
  const unfinished =
    start.byteLength < copy.byteLength && isSame(start, copy.subarray(0, start.byteLength));
  if (!unfinished) return "keep";
  const kind = copyKind(copy);
  if (kind === "owners") return "owners";
  return kind === "ours" && start.byteLength > 0 ? "ours" : "keep";
}

/**
 * Removes the copy at `path`, and says whether it's gone. One the host won't remove is emptied, as it
 * may hold the owner's rules.
 */
async function dropCopy(files: RemoteFiles, path: string): Promise<boolean> {
  if ((await files.remove(path)) !== "refused") return true;
  try {
    await files.send(path, new Uint8Array());
  } catch (error) {
    if (!files.isRefusal(error)) throw error;
  }
  return false;
}

/**
 * Writes `next` over `.htaccess` in place, where the host won't rename over it. Its copy is whole
 * beside it by then. When the write fails, what `.htaccess` holds now says what became of it, and
 * only then whether the write had begun: a host may say it refused and have changed it.
 *
 * Throws `rules-unfinished` unless `.htaccess` is known to be as it was (`before`, `undefined` for
 * none): then it throws the host's refusal, or the failure as it came.
 */
async function writeInPlace(
  files: RemoteFiles,
  before: Uint8Array | undefined,
  next: Uint8Array,
): Promise<void> {
  let failure: unknown;
  let begun = true;
  try {
    const result = await files.send(HTACCESS_FILE, next);
    if (result.sent) return;
    failure = result.refusal;
    begun = false;
  } catch (error) {
    failure = error;
  }
  let now: Uint8Array | undefined;
  let asBefore: boolean;
  try {
    now = await files.read(HTACCESS_FILE);
    if (now !== undefined) asBefore = before !== undefined && isSame(now, before);
    // Nothing to read: only a file that's known to be missing still, or that wasn't touched.
    else {
      asBefore = !begun || (before === undefined && (await files.isThere(HTACCESS_FILE)) === "no");
    }
  } catch {
    throw rulesUnfinished(failure);
  }
  if (now !== undefined && isSame(now, next)) return;
  if (!asBefore) throw rulesUnfinished(failure);
  throw begun ? failure : rulesRefused(failure);
}

/**
 * Replaces the host's `.htaccess`, `before` (`undefined` for none), with `next`, and says whether
 * nothing is left beside it. The copy goes first and is renamed over it, or where the host won't have
 * that, `.htaccess` is written in place. The copy stays while `.htaccess` may be part-written.
 */
async function replaceRules(
  files: RemoteFiles,
  before: Uint8Array | undefined,
  next: Uint8Array,
): Promise<boolean> {
  try {
    const copy = await files.send(RULES_COPY, next);
    if (!copy.sent) throw rulesRefused(copy.refusal);
    if (await files.rename(RULES_COPY, HTACCESS_FILE)) return true;
    await writeInPlace(files, before, next);
  } catch (error) {
    if (isUnfinished(error)) throw error;
    // A lost connection fails this too, and is told by the failure before it.
    await dropCopy(files, RULES_COPY).catch(() => undefined);
    throw files.isRefusal(error) ? rulesRefused(error) : error;
  }
  return dropCopy(files, RULES_COPY);
}

const isUnfinished = (error: unknown) =>
  error instanceof PublishError && error.code === "rules-unfinished";

/** What a publish does around a change to the host's `.htaccess`. */
type RulesPublish = {
  /** The rules to have in it; `undefined` takes Webforge's own lines out. */
  readonly rules: string | undefined;
  /** The host's list says that no copy was left beside it. */
  readonly settled: boolean;
  /** Runs just before the first change to it, if there is one. */
  readonly beforeChange: () => AsyncIterable<PublishEvent>;
  /** It was put back from a copy, with the owner's rules in it: told at once, to be kept. */
  readonly putBack: () => Promise<void>;
  /** What an earlier stop left is put right, or there was nothing: no failure from here is of that. */
  readonly mended: () => void;
};

/** `.htaccess` as it's found, once what an earlier stop left is put right. */
type Mended = {
  /** What it holds; `undefined` when it's missing or can't be read. */
  readonly current: Uint8Array | undefined;
  /** No copy is left beside it. */
  readonly settled: boolean;
};

/**
 * Puts right what a publish stopped as it wrote `.htaccess` left (#3249): a missing or part-written
 * file is put back from the copy beside it, and copies go. Under the old name, only a missing file is
 * put back: those versions replaced it by a rename or removed it first, so one that's there is whole,
 * and the owner's.
 *
 * The copy is never written over before `.htaccess` is whole, so a stop at any step leaves it. Throws
 * `rules-unfinished` when it can't put the file back, or can't tell whether it has to: a copy that may
 * be the only whole one can't be read, or one that can stands beside a file that can't. The copy is
 * only there when a publish was about to change the file. Whatever the destination asks for, nobody
 * else would say so.
 */
async function* mendRules(
  files: RemoteFiles,
  { beforeChange, putBack }: RulesPublish,
): AsyncGenerator<PublishEvent, Mended> {
  let current = await files.read(HTACCESS_FILE);
  let settled = true;
  let known = current !== undefined;
  for (const path of [RULES_COPY, OLD_RULES_COPY]) {
    const old = path === OLD_RULES_COPY;
    const copy = await files.read(path);
    if (copy === undefined) {
      const there = await files.isThere(path);
      if (there === "no") continue;
      // A host that won't say is asked again next time. None may ever be there, so it goes on.
      settled = false;
      if (there === "unsure") continue;
    }
    if (copy?.byteLength === 0) {
      settled = (await files.remove(path)) !== "refused" && settled;
      continue;
    }
    if (!known) {
      const there = await files.isThere(HTACCESS_FILE);
      if (there !== "no") {
        // Cut short as it was sent, the copy came before any change, and nobody should restore it.
        // One that can't be read either may not be there: some hosts refuse every name in `.ht`.
        const untouched =
          copy === undefined || copyKind(copy) === "cut" || (old && there === "yes");
        if (!untouched)
          throw rulesUnfinished(new Error("The host's .htaccess can't be read"), path);
        settled = false;
        continue;
      }
      known = true;
    }
    const whole = old && current !== undefined;
    if (copy === undefined && !whole) {
      throw rulesUnfinished(new Error("The copy of the host's .htaccess can't be read"), path);
    }
    const mend = copy === undefined || whole ? "keep" : mendFrom(current, copy);
    if (copy === undefined || mend === "keep") {
      settled = (await dropCopy(files, path)) && settled;
      continue;
    }
    yield* beforeChange();
    const renamed = await files.rename(path, HTACCESS_FILE);
    if (!renamed) {
      // Written in place from the new name, where a second stop would find it.
      if (old && !(await files.rename(path, RULES_COPY))) {
        throw rulesUnfinished(new Error("The host refused to rename its .htaccess's copy"), path);
      }
      try {
        await writeInPlace(files, current, copy);
      } catch (error) {
        // Whatever stopped it, the file is still as the earlier stop left it, or part-written.
        throw isUnfinished(error) ? error : rulesUnfinished(error);
      }
    }
    current = copy;
    // Before anything else, as a stop in between would leave nobody told.
    if (mend === "owners") await putBack();
    if (!renamed) settled = (await dropCopy(files, RULES_COPY)) && settled;
  }
  return { current, settled };
}

/**
 * Writes `rules` into the host's `.htaccess` in Webforge's block, or takes the block out without
 * them, changing nothing else ({@link withRedirectRules}) and writing only when that changes it. What
 * an earlier stop left is put right first ({@link mendRules}). A file that isn't text is left as it
 * is. Returns whether no copy is left beside it.
 *
 * With rules to write, one the account can't read, or that may be there, stops it with
 * `rules-refused` (#3249): writing over it would lose the owner's. Without, it's left alone.
 *
 * Throws `rules-refused` when `.htaccess` is known to be as it was, `rules-unfinished` when it may be
 * part-written.
 */
export async function* keepRedirectRules(
  files: RemoteFiles,
  publish: RulesPublish,
): AsyncGenerator<PublishEvent, boolean> {
  // Nothing was left to put right, so a failure to read the file isn't of that.
  if (publish.settled) publish.mended();
  const { current, settled } = publish.settled
    ? { current: await files.read(HTACCESS_FILE), settled: true }
    : yield* mendRules(files, publish);
  publish.mended();
  const existing = current === undefined ? undefined : textOf(current);
  if (current !== undefined && existing === undefined) return settled;
  const next = withRedirectRules(existing, publish.rules);
  if (next === existing) return settled;
  if (current === undefined && (await files.isThere(HTACCESS_FILE)) !== "no") throw rulesRefused();
  yield* publish.beforeChange();
  if (next === null || next === undefined) {
    if ((await files.remove(HTACCESS_FILE)) === "refused") throw rulesRefused();
    return settled;
  }
  return (await replaceRules(files, current, new TextEncoder().encode(next))) && settled;
}
