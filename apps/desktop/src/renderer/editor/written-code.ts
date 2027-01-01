import type { CommandHost, WrittenCode } from "@webforge/commands";
import type { StoredComponent } from "@webforge/model";

/** What names one version of a component: its type, which has no line break, and its very code. */
const keyOf = ({ type, source }: Pick<StoredComponent, "type" | "source">) => `${type}\n${source}`;

/** See {@link createWrittenCode}. */
export type WrittenCodeRecord = {
  readonly add: CommandHost["codeWritten"];
  /** Who wrote `component` as it is now, if an AI did while the site is open. */
  readonly of: (component: Pick<StoredComponent, "type" | "source">) => WrittenCode | undefined;
  /**
   * The versions of `component` an AI wrote, back from the one it has now: each was made from the
   * next. The last is a new one, or made from the one the site had (its `before`).
   */
  readonly versionsOf: (
    component: Pick<StoredComponent, "type" | "source">,
  ) => readonly WrittenCode[];
};

/**
 * Which of the site's own components an AI wrote while it's open, and what each was before (C12,
 * #2170), in memory only: what the review of one says and offers. It decides nothing about what may
 * be drawn or trusted, which main does.
 *
 * By the component's type and its very code, so an Undo or a Redo finds the right version. What's
 * known first of a version stays: an AI that puts back code the site had isn't who wrote that.
 */
export function createWrittenCode(): WrittenCodeRecord {
  const written = new Map<string, WrittenCode>();
  /** The versions an AI changed: whose they were was settled before it did. */
  const earlier = new Set<string>();
  const of: WrittenCodeRecord["of"] = (component) => written.get(keyOf(component));
  return {
    add: (version) => {
      const key = keyOf(version.component);
      if (version.before !== undefined) earlier.add(keyOf(version.before));
      if (!written.has(key) && !earlier.has(key)) written.set(key, version);
    },
    of,
    // It ends: a version is only ever made from one that was known before it.
    versionsOf: (component) => {
      const versions: WrittenCode[] = [];
      for (let next = of(component); next !== undefined; ) {
        versions.push(next);
        next = next.before === undefined ? undefined : of(next.before);
      }
      return versions;
    },
  };
}
