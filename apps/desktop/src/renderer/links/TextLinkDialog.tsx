import type { LinkAnswer } from "@webforge/engine";
import { type RichTextLink, richTextHref, richTextLinkValue, type SiteDoc } from "@webforge/model";
import type { ComponentLibrary } from "@webforge/site-components";
import type { LinkFieldChange } from "../editor/link-change.js";
import { LinkDialog } from "./LinkDialog.js";
import { tellLinkNotSaved } from "./link-notice.js";
import { linkTargets } from "./link-targets.js";

// A link asked for by an editor of rich text, answered by the link dialog: the canvas's
// (`RichTextLinkHost`) and the Edit panel's field (`fields/richtext/`, #2853) both ask this way.

/** A link asked for, waiting for the dialog. */
export type TextLinkRequest<At> = {
  /** The link at the caret, if there is one. */
  readonly current: RichTextLink | null;
  /** Where the link goes, as the editor that asked says it. */
  readonly at: At;
  /** The site as it was when the link was asked for (R9). */
  readonly site: SiteDoc;
  /** The link chosen, or undefined to leave the text as it is. */
  readonly answer: (chosen: LinkAnswer | undefined) => void;
};

/** Asks for links, one at a time: `show` is given the request to show, or null once it's answered. */
export function createTextLinkRequests<At>(
  show: (request: TextLinkRequest<At> | null) => void,
  currentSite: () => SiteDoc,
) {
  let open: TextLinkRequest<At> | null = null;
  return {
    ask: (current: RichTextLink | null, at: At) =>
      new Promise<LinkAnswer | undefined>((resolve) => {
        // A new request answers one still open: it leaves its text as it is.
        open?.answer(undefined);
        const next: TextLinkRequest<At> = {
          current,
          at,
          site: currentSite(),
          answer: (chosen) => {
            if (open === next) {
              open = null;
              show(null);
            }
            resolve(chosen);
          },
        };
        open = next;
        show(next);
      }),
    /** Leaves the text of a request still open as it is. Whether there was one. */
    cancel: () => {
      const waiting = open !== null;
      open?.answer(undefined);
      return waiting;
    },
  };
}

/** The link dialog for `request`, open while there is one. */
export function TextLinkDialog<At>({
  request,
  currentSite,
  library,
  onLink,
}: {
  readonly request: TextLinkRequest<At> | null;
  readonly currentSite: () => SiteDoc;
  readonly library: () => ComponentLibrary;
  /**
   * A link was chosen, `href` as the text will have it: called just before the text gets it, and not
   * at all if the text changed meanwhile, which the person is told instead (#3104).
   */
  readonly onLink: (change: LinkFieldChange, href: string, at: At) => void;
}) {
  return (
    <LinkDialog
      open={request !== null}
      link={
        request === null || request.current === null
          ? undefined
          : richTextLinkValue(request.current)
      }
      site={request?.site ?? currentSite()}
      targets={request === null ? [] : linkTargets(request.site, library())}
      onSave={(change) => {
        if (request === null) return;
        const { link } = change;
        if (link === undefined) {
          request.answer({ link: null, changed: () => tellLinkNotSaved() });
          return;
        }
        const href = richTextHref(link);
        const { at } = request;
        request.answer({
          link: { href, newTab: link.newTab === true },
          applying: () => onLink(change, href, at),
          changed: () => tellLinkNotSaved(),
        });
      }}
      onCancel={() => request?.answer(undefined)}
    />
  );
}
