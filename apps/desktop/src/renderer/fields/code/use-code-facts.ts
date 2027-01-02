import type { FieldSpec } from "@webforge/editor-ui";
import type { ReadonlyStore } from "@webforge/history";
import { httpsAddress } from "@webforge/model";
import { emitter } from "@webforge/model/emitter";
import { allowedFilesOf } from "@webforge/site-check";
import { useEffect, useState } from "react";
import type { CanvasApi } from "../../../shared/ipc/canvas.js";
import { type CodeChecks, type SiteNames, siteFactsOf } from "../../code-editor/index.js";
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
 * checked again whenever anything the checks read has changed: the allowed addresses or the files
 * kept with the site and, for CSS alone, the theme, the pages, every page read, and the list of
 * classes and variables come. So typing HTML doesn't read the whole site again at each pause.
 * `allowed` are a form's addresses in place of the site's, before they're saved.
 */
export function useCodeFacts(
  { session, canvas, allowListConfirmed }: CodeFactsSource,
  { language, allowed, anchors }: Pick<FieldSpec<"code">, "language" | "allowed" | "anchors">,
): CodeFacts {
  const facts = siteFactsOf(session);
  const theme = useDocument(session, (site) => site.theme);
  // One that can't be listed only leaves its classes out of what completion offers.
  const { catalogue } = useClassCatalogue(canvas, theme);
  const [checkAgain] = useState(() => emitter());
  const typed = allowed?.join("\n");
  // biome-ignore lint/correctness/useExhaustiveDependencies: what the checks read, not this effect.
  useEffect(() => checkAgain.emit(), [catalogue, typed]);

  const names = () => {
    const all = facts.read(catalogue).names;
    return { ...all, ids: anchors?.() ?? all.ids };
  };
  const checks = (): CodeChecks => {
    const site = session.history.document.getState();
    const { settings } = site;
    // What only a stylesheet's checks read, as it takes the whole site.
    const read = language === "css" ? facts.read(catalogue) : undefined;
    // Only what Settings would save: `https://`, half typed, would allow every file.
    const listed =
      allowed === undefined
        ? settings.allowedExternalUrls
        : allowed.flatMap((url) => httpsAddress(url) ?? []);
    return {
      site,
      variables: read?.names.variables ?? [],
      used: read?.used,
      // A list that came with someone else's file counts only once it's confirmed, as its additions.
      allowed: allowedFilesOf(
        { ...site, settings: { ...settings, allowedExternalUrls: listed } },
        allowListConfirmed.getState(),
      ),
      components: session.catalogue(),
    };
  };
  const followChecks = (changed: () => void) => {
    const read = () => {
      const { theme, pages, layout, sharedSections, collections, code, settings } =
        session.history.document.getState();
      const files = [code.bundled, settings.allowedExternalUrls];
      return language === "css"
        ? [...files, theme, pages, layout, sharedSections, collections]
        : files;
    };
    let before = read();
    const stops = [
      checkAgain.add(changed),
      allowListConfirmed.subscribe(changed),
      session.history.document.subscribe(() => {
        const now = read();
        if (now.every((part, index) => part === before[index])) return;
        before = now;
        changed();
      }),
      ...(language === "css" ? [facts.subscribe(changed)] : []),
    ];
    // The pages' classes start to be read, for the first suggestion.
    facts.read(catalogue);
    return () => {
      for (const stop of stops) stop();
    };
  };
  return { names, checks, followChecks };
}
