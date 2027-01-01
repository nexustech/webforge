import type { WrittenCode } from "@webforge/commands";
import { formatList, t } from "@webforge/i18n";
import type { SiteDoc, StoredComponent } from "@webforge/model";
import type { CodeTrust } from "../editor/code-trust.js";
import type { WrittenCodeRecord } from "../editor/written-code.js";

/**
 * Whose code an AI's component is, and what Discard goes back to (C12, #2170).
 *
 * - `made`: the AI made it, from nothing.
 * - `kept`: it changed one whose code was kept on this computer.
 * - `theirs`: it changed one whose code came with the site and never was, which may have said
 *   anything: most of it can still be there.
 */
export type WhoseCode = {
  readonly from: "made" | "kept" | "theirs";
  /** Who wrote it since, the assistant first: "The assistant", "Claude". */
  readonly authors: readonly string[];
  /** The version Discard puts back; none for one it made, which goes. */
  readonly earlier?: StoredComponent | undefined;
  /** The labels of its fields that lost some of what the pages had in them since. */
  readonly losing: readonly string[];
  /** The site holds other code nobody kept, which the AI may have copied into the one it made. */
  readonly besideTheirs: boolean;
  /** Its present code is kept on this computer already: there's nothing to ask. */
  readonly isKept: boolean;
};

/** An AI as a person is told of it: the in-app assistant, or a paired app by its name. */
const authorOf = ({ by }: WrittenCode): string =>
  by.appId === undefined && by.app === t("assistant.name")
    ? t("componentReview.assistant")
    : by.app;

/** Where the code of `component` began, before any AI's change here: none for one an AI made. */
function originOf(
  component: StoredComponent,
  versionsOf: WrittenCodeRecord["versionsOf"],
): StoredComponent | undefined {
  const versions = versionsOf(component);
  return versions.length === 0 ? component : versions.at(-1)?.before;
}

/**
 * Whose code `component` is, as far as `trust` says what's kept on this computer: its versions are
 * followed back to the first that is, or to where they began. Nothing when main can't say: what
 * Discard would go back to isn't known then.
 */
export async function whoseCode(
  component: StoredComponent,
  site: SiteDoc,
  versionsOf: WrittenCodeRecord["versionsOf"],
  trust: Pick<CodeTrust, "untrustedSources">,
): Promise<WhoseCode | undefined> {
  const versions = versionsOf(component);
  const others = Object.values(site.components).flatMap((each) => {
    const origin = each.id === component.id ? undefined : originOf(each, versionsOf);
    return origin === undefined ? [] : [origin.source];
  });
  const before = versions.flatMap((version) => version.before ?? []);
  const untrusted = await trust.untrustedSources([
    component.source,
    ...before.map((each) => each.source),
    ...others,
  ]);
  if (untrusted === undefined) return undefined;
  const kept = versions.findIndex(
    (version) => version.before !== undefined && !untrusted.has(version.before.source),
  );
  const since = kept === -1 ? versions : versions.slice(0, kept + 1);
  const earlier = since.at(-1)?.before;
  const from = kept !== -1 ? "kept" : earlier === undefined ? "made" : "theirs";
  const assistant = t("componentReview.assistant");
  const authors = [...new Set(since.toReversed().map(authorOf))].sort(
    (one, other) => Number(other === assistant) - Number(one === assistant),
  );
  return {
    from,
    authors,
    earlier,
    losing: [...new Set(since.toReversed().flatMap((version) => version.losing))],
    besideTheirs: from === "made" && others.some((source) => untrusted.has(source)),
    isKept: !untrusted.has(component.source),
  };
}

/** {@link WhoseCode} in words, for the review's first line. */
export const whoseCodeText = ({ from, authors }: WhoseCode): string =>
  t(`componentReview.${from}`, { who: formatList(authors) });
