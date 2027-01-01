import { Button, Dialog, DialogCancel, Loading } from "@webforge/editor-ui";
import { type DisabledReasonText, reason, t } from "@webforge/i18n";
import { shownComponentName } from "@webforge/site-components";
import { TriangleAlertIcon } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { useStore } from "zustand";
import { Problem, problemText } from "../component-problems/index.js";
import { HelpButton } from "../help/index.js";
import { ignoreSecondClick } from "../shell/double-click.js";
import { useLastShown } from "../shell/last-shown.js";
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
  const warnings = picture.status === "drawn" ? picture.warnings : [];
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
      {whose?.besideTheirs === true ? (
        <Warning>
          <p className="m-0">{t("componentReview.besideTheirs")}</p>
        </Warning>
      ) : null}
      <p className="m-0">{t("componentImport.trust")}</p>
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
  if (picture.status === "drawing") return reason("componentReview.drawing.reason");
  return picture.status === "failed" && reason("componentReview.notDrawn.reason");
}

/** Why *Discard* is off, or `false`. */
function discardOff({ whose, busy }: Open): DisabledReasonText | false {
  if (busy === "keep") return reason("componentReview.keep.reason");
  if (busy === "discard") return reason("componentReview.discard.reason");
  return whose === undefined && reason("componentReview.checking.reason");
}

/** The dialog while it's open, or as it was while it fades out. */
function Review({
  shown,
  controller,
  previews: source,
}: {
  readonly shown: Open;
  readonly controller: ComponentReview;
  readonly previews: DraftPreviewSource;
}) {
  const { component, picture, failed } = shown;
  const name = shownComponentName(component.descriptor);
  // One for each picture: another version's are its own.
  const previews = useMemo(
    () =>
      picture.status === "drawn"
        ? createDraftPreviews(source, component, picture.drawing, picture.node)
        : undefined,
    [source, component, picture],
  );
  const [pastEdge, setPastEdge] = useState<typeof previews>();
  return (
    <StylingFrame
      // A long name wraps before it reaches the **?** beside the X.
      title={<span className="block pr-8">{t("componentImport.keep.title", { name })}</span>}
      // Its line is there before its words, so nothing under it moves.
      description={shown.whose === undefined ? "\u00A0" : whoseCodeText(shown.whose)}
      aria-busy={picture.status === "drawing"}
      preview={
        picture.status === "drawing" ? (
          <NoPicture>
            <Loading>{t("componentReview.drawing", { name })}</Loading>
          </NoPicture>
        ) : picture.status === "failed" ? (
          <NoPicture>
            <p role="alert" className="m-0">
              {t(picture.again ? "componentReview.notDrawn.again" : "componentReview.notDrawn")}
            </p>
            {picture.again ? (
              <Button type="button" variant="outline" onClick={() => controller.drawAgain()}>
                {t("componentReview.tryAgain")}
              </Button>
            ) : null}
          </NoPicture>
        ) : (
          <PreviewStrip
            label={t("componentReview.preview")}
            draw={(device) => previews?.draw(device)}
          />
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
            unavailable={discardOff(shown)}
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
}: {
  readonly controller: ComponentReview;
  readonly previews: DraftPreviewSource;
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
      {shown === null ? null : <Review shown={shown} controller={controller} previews={previews} />}
    </Dialog>
  );
}
