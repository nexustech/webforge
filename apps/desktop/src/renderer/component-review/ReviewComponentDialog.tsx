import { Button, Dialog, DialogCancel, Loading } from "@webforge/editor-ui";
import type { ReadonlyStore } from "@webforge/history";
import { type DisabledReasonText, reason, t } from "@webforge/i18n";
import { shownComponentName } from "@webforge/site-components";
import { TriangleAlertIcon } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { useStore } from "zustand";
import { Problem, problemText } from "../component-problems/index.js";
import { HelpButton } from "../help/index.js";
import { ignoreSecondClick } from "../shell/double-click.js";
import { useLastShown } from "../shell/last-shown.js";
import { type EditorPreferences, usePreferences } from "../shell/preferences-store.js";
import { PreviewStrip, StylingFrame } from "../theme/index.js";
import type { ComponentReview, ReviewState } from "./component-review.js";
import { createDraftPreviews, type DraftPreviewSource } from "./draft-previews.js";
import { whoseCodeText } from "./whose-code.js";

type Open = Extract<ReviewState, { readonly step: "open" }>;

/** Something to look at before keeping it, after the sign for it. */
function Warning({ children }: { readonly children: ReactNode }) {
  return (
    <div className="flex gap-2">
      <TriangleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** Whose code it is, what keeping it means, and what to look at first: one region that scrolls. */
function About({ shown, isPastEdge }: { readonly shown: Open; readonly isPastEdge: boolean }) {
  const { whose, picture, changed } = shown;
  const warnings = "warnings" in picture ? picture.warnings : [];
  return (
    <section
      aria-label={t("componentImport.keep.title", {
        name: shownComponentName(shown.component.descriptor),
      })}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: a region that scrolls
      tabIndex={0}
      className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto rounded-sm p-2 text-sm [overflow-wrap:anywhere] outline-none focus-visible:focus-ring-inset"
    >
      {changed ? (
        <p role="status" className="m-0 font-medium">
          {t("componentReview.changed")}
        </p>
      ) : null}
      <p className="m-0">{t("componentImport.trust")}</p>
      {whose !== undefined && whose !== "unknown" && whose.besideTheirs ? (
        <p className="m-0">{t("componentReview.besideTheirs")}</p>
      ) : null}
      {isPastEdge ? (
        <Warning>
          <p className="m-0">{t("componentReview.pastEdge")}</p>
        </Warning>
      ) : null}
      {warnings.length === 0 ? null : (
        <Warning>
          <h3 className="m-0 text-sm font-medium">{t("componentReview.warnings")}</h3>
          <p className="m-0 text-muted-foreground">{t("componentReview.warningsBody")}</p>
          <ul className="m-0 mt-2 list-none space-y-2 p-0">
            {warnings.map((problem) => (
              <Problem key={problemText(problem)} problem={problem} />
            ))}
          </ul>
        </Warning>
      )}
    </section>
  );
}

/** What stands where the picture will, or why there's none. */
function NoPicture({ children }: { readonly children: ReactNode }) {
  return (
    <div className="flex h-full min-h-0 flex-col items-center justify-center gap-3 p-4 text-center text-sm">
      {children}
    </div>
  );
}

/** Why *Keep the Code* is off, or `false`. */
function keepOff({ picture, busy }: Open): DisabledReasonText | false {
  if (busy === "keep") return reason("componentReview.keep.reason");
  if (busy === "discard") return reason("componentReview.discard.reason");
  if (picture.status === "shown") return false;
  if (picture.status !== "failed") return reason("componentReview.drawing.reason");
  return reason(
    picture.again === "no"
      ? "componentReview.notDrawn.reason"
      : "componentReview.notDrawn.again.reason",
  );
}

/** Why *Discard* is off, or `false`. */
function discardOff({ whose, busy }: Open, isLocked: boolean): DisabledReasonText | false {
  if (busy === "keep") return reason("componentReview.keep.reason");
  if (busy === "discard") return reason("componentReview.discard.reason");
  if (isLocked) return reason("shell.disabled.layoutLocked");
  if (whose === "unknown") return reason("componentReview.unknown.reason");
  return whose === undefined && reason("componentReview.checking.reason");
}

/** What a picture that isn't drawn has to show. */
const NO_DRAWING = { drawing: undefined, node: undefined } as const;

/** What's said where there's no picture, by what trying again can do. */
const NOT_DRAWN = {
  now: "componentReview.notDrawn.again",
  perhaps: "componentReview.notDrawn.perhaps",
  no: "componentReview.notDrawn",
} as const;

/** The dialog while it's open, or as it was while it fades out. */
function Review({
  shown,
  controller,
  previews: source,
  preferences,
}: {
  readonly shown: Open;
  readonly controller: ComponentReview;
  readonly previews: DraftPreviewSource;
  readonly preferences: ReadonlyStore<EditorPreferences>;
}) {
  const { component, picture, failed, whose } = shown;
  const isLocked = usePreferences(preferences, ({ mode }) => mode !== "design");
  const name = shownComponentName(component.descriptor);
  const { drawing, node } = "drawing" in picture ? picture : NO_DRAWING;
  // One for each drawing: another version's are its own.
  const previews = useMemo(
    () =>
      drawing === undefined
        ? undefined
        : createDraftPreviews(source, component, drawing, node, (isShown) =>
            controller.pictured(drawing, isShown),
          ),
    [source, component, drawing, node, controller],
  );
  const [pastEdge, setPastEdge] = useState<typeof previews>();
  return (
    <StylingFrame
      // A long name wraps before it reaches the **?** beside the X.
      title={<span className="block pr-8">{t("componentImport.keep.title", { name })}</span>}
      // Its line is there before its words, so nothing under it moves.
      description={whose === undefined || whose === "unknown" ? "\u00A0" : whoseCodeText(whose)}
      aria-busy={picture.status === "drawing" || picture.status === "drawn"}
      preview={
        picture.status === "failed" ? (
          <NoPicture>
            <p role="alert" className="m-0">
              {t(NOT_DRAWN[picture.again])}
            </p>
            {picture.again === "no" ? null : (
              <Button type="button" variant="outline" onClick={() => controller.drawAgain()}>
                {t("componentReview.tryAgain")}
              </Button>
            )}
          </NoPicture>
        ) : (
          <div className="relative h-full min-h-0">
            {picture.status === "shown" ? null : (
              <div className="absolute inset-0">
                <NoPicture>
                  <Loading>{t("componentReview.drawing", { name })}</Loading>
                </NoPicture>
              </div>
            )}
            {previews === undefined ? null : (
              // There, at its own size, while its styles are made: unseen, never `hidden`.
              <div className={picture.status === "shown" ? "h-full" : "invisible h-full"}>
                <PreviewStrip
                  label={t("componentReview.preview")}
                  draw={(device) => previews.draw(device)}
                />
              </div>
            )}
          </div>
        )
      }
      actions={
        // The dialog can open or close between a double-click's two clicks.
        <div
          className="ml-auto flex flex-wrap justify-end gap-2"
          onClickCapture={ignoreSecondClick}
        >
          <HelpButton topic="componentReview" className="absolute top-2.5 right-9" />
          <Button
            type="button"
            variant="outline"
            unavailable={discardOff(shown, isLocked)}
            onClick={() => void controller.discard()}
          >
            {t("componentReview.discard")}
          </Button>
          <DialogCancel onClick={() => controller.close()}>
            {t("componentImport.keep.cancel")}
          </DialogCancel>
          <Button type="button" unavailable={keepOff(shown)} onClick={() => void controller.keep()}>
            {t("componentImport.keep.confirm")}
          </Button>
        </div>
      }
    >
      <About shown={shown} isPastEdge={previews !== undefined && pastEdge === previews} />
      {failed === undefined ? null : (
        <p role="alert" className="m-0 pt-3 text-sm [overflow-wrap:anywhere]">
          {t(`componentReview.failed.${failed}`)}
        </p>
      )}
      {previews?.phoneEdge((isPast) => setPastEdge(isPast ? previews : undefined))}
    </StylingFrame>
  );
}

/**
 * *Keep the Code…* for a section or an element an AI wrote (C12, #2170): it's drawn as a computer
 * and a phone show it, with whose code it is and what its check warned of. Closing it any way but
 * *Keep the Code* and *Discard* leaves everything as it was.
 */
export function ReviewComponentDialog({
  controller,
  previews,
  preferences,
}: {
  readonly controller: ComponentReview;
  readonly previews: DraftPreviewSource;
  /** Whether it's Content mode, where nothing is discarded. */
  readonly preferences: ReadonlyStore<EditorPreferences>;
}) {
  const now = useStore(controller.state);
  const shown = useLastShown(now.step === "open" ? now : null);
  return (
    <Dialog
      open={now.step === "open"}
      onOpenChange={(open) => {
        if (!open) controller.close();
      }}
    >
      {shown === null ? null : (
        <Review
          shown={shown}
          controller={controller}
          previews={previews}
          preferences={preferences}
        />
      )}
    </Dialog>
  );
}
