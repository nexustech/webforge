import { Button, CopyButton, EmptyState, Loading } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { type ReactNode, useEffect, useId, useState } from "react";
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import type { WebforgeApi } from "../../../shared/webforge-api.js";
import { callMain } from "../../call-main.js";
import type { EditorSession } from "../editor-session.js";
import {
  type ClassGroup,
  groupsDrawn,
  type ItemCssApi,
  type ItemCssState,
  itemCssOf,
  tokensIn,
} from "../item-css.js";
import type { OwnDrawings } from "../own-drawings.js";
import { useDocument, useUi } from "../use-document.js";

/** How long the document must stay unchanged before the tab asks for the CSS again. */
const REFRESH_DELAY_MS = 300;

/** What the CSS tab uses besides the document: the canvas styles worker, the clipboard, Settings. */
export type ItemCssServices = {
  /** The canvas styles worker, which writes the item as the export does. */
  readonly api: ItemCssApi;
  /** Puts text on the system clipboard (through main: the renderer has no web permissions). */
  readonly copyText: (text: string) => Promise<unknown>;
  /** Changes as `api` may answer otherwise for the same site: a component of its own was drawn. */
  readonly drawings?: OwnDrawings["count"] | undefined;
  /** Opens the Stylesheet panel, where CSS of the person's own goes (F-ED-15, 6.8). */
  readonly onOpenStylesheet?: (() => void) | undefined;
};

/** A site with no component of its own to draw. */
const NO_DRAWINGS: OwnDrawings["count"] = createStore(() => 0);

/** The CSS tab's worker and clipboard through `api`, the preload API (#668). */
export const itemCssThrough = (
  api: Pick<WebforgeApi, "canvas" | "clipboard">,
): Omit<ItemCssServices, "onOpenStylesheet"> => ({
  api: {
    itemHtml: (request) => api.canvas.itemHtml(request),
    classCss: (theme, classes) => api.canvas.classCss(theme, classes),
  },
  copyText: (text) => api.clipboard.copyText(text),
});

/** Props of {@link ItemCssView}. */
export type ItemCssViewProps = ItemCssServices & {
  readonly session: Pick<EditorSession, "history" | "ui">;
  /** The selected item's classes, by the Appearance control that set them. */
  readonly groups: readonly ClassGroup[];
  /** A control's name, as the Style tab labels it. */
  readonly labelOf: (field: string) => string;
};

/** A part's Copy button, which says so for a moment once it has copied. */
function PartCopy({
  part,
  text,
  copyText,
}: {
  readonly part: string;
  readonly text: string;
  readonly copyText: ItemCssViewProps["copyText"];
}) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <CopyButton
      size="sm"
      variant="ghost"
      aria-label={t("itemCss.copy.label", { part })}
      icon
      copied={copied}
      label={t("itemCss.copy")}
      copiedLabel={t("itemCss.copied")}
      onClick={() => {
        void callMain(() => copyText(text).then(() => true), {
          context: "itemCss.copy",
          failed: t("site.clipboard.copyFailed"),
        }).then((done) => {
          if (done === true) setCopied(true);
        });
      }}
    />
  );
}

/** One part of the tab: its heading and Copy button, then what it shows. */
function Part({
  title,
  hint,
  copy,
  copyText,
  children,
}: {
  readonly title: string;
  readonly hint?: string;
  /** What Copy puts on the clipboard; no Copy button without it. */
  readonly copy?: string | undefined;
  readonly copyText: ItemCssViewProps["copyText"];
  readonly children: ReactNode;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-1">
      <div className="flex items-center gap-2">
        <h4 id={id} className="text-xs font-semibold uppercase text-muted-foreground">
          {title}
        </h4>
        {copy === undefined ? null : (
          <span className="ml-auto">
            <PartCopy part={title} text={copy} copyText={copyText} />
          </span>
        )}
      </div>
      {hint === undefined ? null : <p className="text-xs text-muted-foreground">{hint}</p>}
      {children}
    </section>
  );
}

/**
 * Code as it's written, kept on its lines and scrolled sideways rather than wrapped. Focusable, so
 * keyboard users can scroll it (WCAG 2.1.1), as the app's scroll areas are.
 */
const Code = ({ children }: { readonly children: string }) => (
  <pre
    // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region keyboards must reach.
    tabIndex={0}
    className="max-h-64 overflow-auto rounded-md border border-border bg-muted/40 p-2 font-mono text-xs outline-none focus-visible:focus-ring"
  >
    {children}
  </pre>
);

/**
 * Advanced mode's *CSS* tab (3.14, CT-7): the selected item as the export writes it, its classes by
 * the Appearance control that set them with the theme tokens behind each, and the rules they make
 * in the site's stylesheet. Read only: Webforge writes it again on the next change, so the tab says
 * so and points at Custom Code. It follows the document, asking again once it has been still for a
 * moment; nothing is logged.
 */
export function ItemCssView({
  session,
  api,
  copyText,
  groups: allGroups,
  labelOf,
  onOpenStylesheet,
  drawings = NO_DRAWINGS,
}: ItemCssViewProps) {
  const site = useDocument(session, (doc) => doc);
  const pageId = useUi(session, (ui) => ui.pageId);
  const nodeId = useUi(session, (ui) => ui.nodeId);
  const drawn = useStore(drawings);
  // Each answer with the item it's for: another item's shows as loading, not as this one's.
  const item = `${pageId}/${nodeId ?? ""}`;
  const [answer, setAnswer] = useState<{ readonly item: string; readonly css: ItemCssState }>();
  const css = answer?.item === item ? answer.css : "loading";
  // biome-ignore lint/correctness/useExhaustiveDependencies: `drawn` asks again, as `api` reads it.
  useEffect(() => {
    if (nodeId === null) return;
    let current = true;
    const timer = setTimeout(() => {
      void itemCssOf(site, pageId, nodeId, api)
        .catch((): ItemCssState => ({ status: "failed" }))
        .then((next) => {
          if (current) setAnswer({ item: `${pageId}/${nodeId}`, css: next });
        });
    }, REFRESH_DELAY_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [site, pageId, nodeId, api, drawn]);

  const rules = css !== "loading" && css.status === "ready" ? css.rules : [];
  const cssOf = (classes: string) =>
    classes
      .split(" ")
      .flatMap((name) => rules.find((rule) => rule.className === name)?.css ?? [])
      .join("\n");
  const groups =
    css !== "loading" && css.status === "ready" ? groupsDrawn(allGroups, css.html) : [];
  const classesText = groups.map((group) => `${labelOf(group.field)}: ${group.classes}`).join("\n");
  return (
    <div className="flex flex-col gap-3 p-3 text-sm">
      <p className="text-xs text-muted-foreground">
        {t("itemCss.note")}{" "}
        {onOpenStylesheet === undefined ? null : (
          <Button
            size="sm"
            variant="link"
            className="-my-1 align-baseline"
            onClick={onOpenStylesheet}
          >
            {t("itemCss.openStylesheet")}
          </Button>
        )}
      </p>
      <Loading busy={css === "loading"} className="items-start">
        {t("itemCss.loading")}
      </Loading>
      {css === "loading" ? (
        // There and empty while it's written, so what it says next is read out.
        <p role="status" className="sr-only" />
      ) : css.status === "hidden" ? (
        <p role="status" className="text-muted-foreground">
          {t("itemCss.hidden")}
        </p>
      ) : css.status === "failed" ? (
        <p role="status" className="text-muted-foreground">
          {t("itemCss.failed")}
        </p>
      ) : (
        <>
          <Part
            title={t("itemCss.markup")}
            hint={t("itemCss.markup.hint")}
            copy={css.html}
            copyText={copyText}
          >
            <Code>{css.html}</Code>
          </Part>
          <Part
            title={t("itemCss.classes")}
            copy={groups.length === 0 ? undefined : classesText}
            copyText={copyText}
          >
            {groups.length === 0 ? (
              <EmptyState>{t("itemCss.classes.none")}</EmptyState>
            ) : (
              <dl className="flex flex-col gap-1.5">
                {groups.map((group) => {
                  const tokens = tokensIn(cssOf(group.classes));
                  return (
                    <div key={group.field} className="flex flex-col">
                      <dt className="font-medium">
                        {labelOf(group.field)}
                        {group.fromLook === true ? (
                          <span className="font-normal text-muted-foreground">
                            {" "}
                            {t("itemCss.classes.fromLook")}
                          </span>
                        ) : null}
                      </dt>
                      <dd className="font-mono text-xs [overflow-wrap:anywhere]">
                        {group.classes}
                      </dd>
                      {tokens.length === 0 ? null : (
                        <dd className="text-xs text-muted-foreground">
                          {/* pieces: a list of the theme's token names, which are code */}
                          {t("itemCss.classes.tokens", { tokens: tokens.join(", ") })}
                        </dd>
                      )}
                    </div>
                  );
                })}
              </dl>
            )}
          </Part>
          <Part
            title={t("itemCss.rules")}
            copy={rules.length === 0 ? undefined : rules.map((rule) => rule.css).join("\n\n")}
            copyText={copyText}
          >
            {rules.length === 0 ? (
              <EmptyState>{t("itemCss.rules.none")}</EmptyState>
            ) : (
              <Code>{rules.map((rule) => rule.css).join("\n\n")}</Code>
            )}
          </Part>
        </>
      )}
    </div>
  );
}
