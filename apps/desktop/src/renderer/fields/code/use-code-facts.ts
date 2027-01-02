import type { ReadonlyStore } from "@webforge/history";
import { allowedFilesOf } from "@webforge/site-check";
import { useEffect, useRef, useState } from "react";
import type { CanvasApi } from "../../../shared/ipc/canvas.js";
import { type CodeChecks, createSiteFacts, type SiteNames } from "../../code-editor/index.js";
import type { EditorSession } from "../../editor/editor-session.js";
import { useDocument } from "../../editor/use-document.js";
import { useClassCatalogue } from "../classes/class-catalogue.js";

/** What a code editor reads of the open site. */
export type CodeFactsSource = {
  readonly session: Pick<EditorSession, "history" | "library" | "catalogue">;
  /** The canvas styles worker, for the classes the site's styles have. */
  readonly canvas: () => CanvasApi;
  /** Whether the owner has confirmed the addresses Settings allow (#649). */
  readonly allowListConfirmed: ReadonlyStore<boolean>;
  /** The anchors a link in the code can go to, where they aren't all of the site's. */
  readonly anchors?: (() => readonly string[] | undefined) | undefined;
};

/** What a code editor suggests, and what its checks read, as the site is when it asks. */
export type CodeFacts = {
  readonly names: () => SiteNames;
  readonly checks: () => CodeChecks;
  /** Calls `changed` when the checks may find something else in the same code. Returns how to stop. */
  readonly followChecks: (changed: () => void) => () => void;
};

/**
 * The open site for a code editor (#1223): the Stylesheet's, and each code field's. What was marked is
 * checked again whenever anything the checks read has changed: every page read, the list of classes
 * and variables come, the theme, the pages, the allowed addresses or the files kept with the site.
 * `allowed` are a form's addresses in place of the site's, before they're saved.
 */
export function useCodeFacts(
  { session, canvas, allowListConfirmed, anchors }: CodeFactsSource,
  allowed?: readonly string[],
): CodeFacts {
  const [facts] = useState(() => createSiteFacts(session));
  const theme = useDocument(session, (site) => site.theme);
  // One that can't be listed only leaves its classes out of what completion offers.
  const { catalogue } = useClassCatalogue(canvas, theme);
  const asking = useRef(new Set<() => void>());
  const checkAgain = () => {
    for (const changed of asking.current) changed();
  };
  const typed = allowed?.join("\n");
  // biome-ignore lint/correctness/useExhaustiveDependencies: what the checks read, not this effect.
  useEffect(checkAgain, [catalogue, typed]);

  const names = () => {
    const all = facts.read(catalogue).names;
    return { ...all, ids: anchors?.() ?? all.ids };
  };
  const checks = (): CodeChecks => {
    const site = session.history.document.getState();
    const { names, used } = facts.read(catalogue);
    const files = allowedFilesOf(site, allowListConfirmed.getState());
    return {
      site,
      variables: names.variables,
      used,
      // A list that came with someone else's file counts only once it's confirmed, as its additions.
      allowed:
        allowed === undefined || !allowListConfirmed.getState()
          ? files
          : { ...files, allowed: allowed.map((url) => url.trim()).filter((url) => url !== "") },
      components: session.catalogue(),
    };
  };
  const followChecks = (changed: () => void) => {
    asking.current.add(changed);
    const read = () => {
      const { theme, pages, layout, sharedSections, collections, code, settings } =
        session.history.document.getState();
      return [
        ...[theme, pages, layout, sharedSections, collections, code.bundled],
        settings.allowedExternalUrls,
      ];
    };
    let before = read();
    const stops = [
      facts.subscribe(changed),
      allowListConfirmed.subscribe(changed),
      session.history.document.subscribe(() => {
        const now = read();
        if (now.every((part, index) => part === before[index])) return;
        before = now;
        changed();
      }),
    ];
    return () => {
      asking.current.delete(changed);
      for (const stop of stops) stop();
    };
  };
  return { names, checks, followChecks };
}
