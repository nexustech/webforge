import {
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  WithTooltip,
} from "@webforge/editor-ui";
import type { CanvasEngine } from "@webforge/engine";
import { t } from "@webforge/i18n";
import { sameJson } from "@webforge/model";
import { ChevronRightIcon } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";
import { useFitLevel } from "../shell/toolbar-fit.js";
import { type Crumb, selectionPath } from "./breadcrumbs.js";
import type { EditorSession } from "./editor-session.js";
import { useDocument, useUi } from "./use-document.js";

/** The breadcrumb line's own box: always there, one line tall (UI5b). Its stories draw it too. */
export const BREADCRUMB_LINE_CLASS =
  "flex h-8 shrink-0 items-center gap-2 border-border border-b px-2";

/** Props of {@link CanvasBreadcrumbs}. */
export type CanvasBreadcrumbsProps = {
  readonly session: EditorSession;
  readonly engine: CanvasEngine | null;
  /** At the line's right end: the selected element's own toolbar (SP-4, UI5b). */
  readonly end?: ReactNode;
};

/**
 * The breadcrumb line under the canvas toolbar (1.30, UX-9): where the selected element is, as
 * Page › Section › … › Element. A click selects that step (the page: nothing), and the pointer or
 * focus on one outlines it on the canvas. The selected element's own toolbar is at its right end
 * (UI5b, #1458): the line is always there, so a toolbar appearing never moves the canvas. Short of
 * room, the steps between the page and the element fold into a "…" menu, one at a time (#1458).
 */
export function CanvasBreadcrumbs({ session, engine, end }: CanvasBreadcrumbsProps) {
  const pageId = useUi(session, (ui) => ui.pageId);
  const nodeId = useUi(session, (ui) => ui.nodeId);
  // Redrawn when a step's title changes, not on every keystroke in the page.
  const crumbs = useDocument(
    session,
    (site) => selectionPath(site, pageId, nodeId, session.library),
    sameJson,
  );
  const outline = (id: string | null) => engine?.outline(id);
  // A step under the pointer can go without the pointer leaving it (Esc, Delete or Undo while it
  // is there): its outline goes with the selection or page it belonged to, or with the bar.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new selection or page runs the cleanup.
  useEffect(() => () => engine?.outline(null), [engine, pageId, nodeId]);

  return (
    <div className={BREADCRUMB_LINE_CLASS}>
      <BreadcrumbSteps crumbs={crumbs} onSelect={(id) => session.select(id)} onOutline={outline} />
      {end}
    </div>
  );
}

/** What {@link BreadcrumbSteps} shows, and what a step does. */
type TrailProps = {
  readonly crumbs: readonly Crumb[];
  readonly onSelect: (id: string | null) => void;
  readonly onOutline: (id: string | null) => void;
};

/**
 * The breadcrumb line's steps, as {@link CanvasBreadcrumbs} shows them: for it and for the stories
 * that draw the line (#1731). They keep room for the page, "…" and the element as the element's
 * toolbar fits itself.
 */
export function BreadcrumbSteps(props: TrailProps) {
  return (
    <nav aria-label={t("canvas.breadcrumbs")} className="flex min-w-28 flex-1 items-center">
      <Trail {...props} />
    </nav>
  );
}

/**
 * The steps, the middle ones folded into "…" as far as the line needs ({@link useFitLevel}); then,
 * if even that doesn't fit, squeezed.
 */
function Trail({ crumbs, onSelect, onOutline }: TrailProps) {
  const list = useRef<HTMLOListElement>(null);
  // Each level folds one more step, from the first after the page; the page and the selected
  // element always show. The level after the last fold squeezes the steps that are left.
  const most = Math.max(0, crumbs.length - 2);
  // Fitted afresh for another trail, staying mounted so a focused step keeps the focus; and in the
  // render a step is renamed, before paint, as a longer name widens it (#2488).
  const level = useFitLevel(list, most + 1, {
    content: crumbs.map((crumb) => crumb.id ?? "page").join(" "),
    shown: crumbs.map((crumb) => crumb.label).join("\n"),
  });
  const folded = Math.min(level, most);
  // Squeezed: the steps may cut off with an ellipsis, down to their least widths, with less padding
  // and no gaps, so each keeps its first letter and the whole ellipsis in any system's fonts, and
  // together they take no more than they did (#1890).
  const squeezed = level > most;
  const hidden = crumbs.slice(1, 1 + folded);
  const names = hidden.map((crumb) => crumb.label).join(" › ");
  const step = (crumb: Crumb, index: number) => {
    const last = index === crumbs.length - 1;
    return (
      <li
        key={crumb.id ?? "page"}
        // Whole until every step that can fold has; then, squeezed, the rest may cut off with an
        // ellipsis. The page's step gives way first, so a long page name never squeezes the
        // selected element's to nothing (#1731).
        className={cn(
          "flex items-center",
          !squeezed
            ? "shrink-0 gap-0.5"
            : index === 0 && !last
              ? "min-w-7.5 shrink-100"
              : "min-w-10.5",
        )}
      >
        {index === 0 ? null : (
          <ChevronRightIcon aria-hidden className="size-3 shrink-0 text-muted-foreground" />
        )}
        {/* Up to 12 rem: a longer name is cut, and whole in a tooltip while it is (#1731). */}
        <WithTooltip tooltip={crumb.label} whenCut>
          <button
            type="button"
            aria-current={last ? "location" : undefined}
            className={cn(
              "h-7 max-w-48 truncate rounded-sm outline-none",
              squeezed ? "px-0.5" : "px-1.5",
              "hover:bg-hover focus-visible:focus-ring",
              last ? "font-medium text-foreground" : "text-muted-foreground",
            )}
            onClick={() => onSelect(crumb.id)}
            onPointerEnter={() => onOutline(crumb.id)}
            onPointerLeave={() => onOutline(null)}
            onFocus={() => onOutline(crumb.id)}
            onBlur={() => onOutline(null)}
          >
            {crumb.label}
          </button>
        </WithTooltip>
      </li>
    );
  };
  return (
    <ol
      ref={list}
      // Clipped sideways only, so a focused step's ring shows above and below it.
      className={cn(
        "m-0 flex min-w-0 flex-1 list-none items-center overflow-x-clip p-0 text-xs",
        !squeezed && "gap-0.5",
      )}
    >
      {crumbs[0] === undefined ? null : step(crumbs[0], 0)}
      {hidden.length === 0 ? null : (
        <li className={cn("flex shrink-0 items-center", !squeezed && "gap-0.5")}>
          <ChevronRightIcon aria-hidden className="size-3 shrink-0 text-muted-foreground" />
          {/* The folded steps stay in the list for a screen reader, unseen. */}
          {hidden.map((crumb) => (
            <span key={crumb.id ?? "page"} className="sr-only">
              {crumb.label}
            </span>
          ))}
          <DropdownMenu>
            <WithTooltip tooltip={names}>
              <DropdownMenuTrigger
                // 24 px wide at least, as every control is.
                className={cn(
                  "h-7 min-w-7 rounded-sm px-1.5 text-muted-foreground outline-none",
                  "hover:bg-hover focus-visible:focus-ring",
                )}
                // The steps it holds are in the list for a screen reader already.
                aria-label={t("canvas.breadcrumbs.more")}
              >
                …
              </DropdownMenuTrigger>
            </WithTooltip>
            <DropdownMenuContent align="start">
              {hidden.map((crumb) => (
                <DropdownMenuItem
                  key={crumb.id ?? "page"}
                  onSelect={() => onSelect(crumb.id)}
                  onFocus={() => onOutline(crumb.id)}
                  onBlur={() => onOutline(null)}
                >
                  {crumb.label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </li>
      )}
      {crumbs.slice(1 + folded).map((crumb, index) => step(crumb, 1 + folded + index))}
    </ol>
  );
}
