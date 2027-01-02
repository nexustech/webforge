import {
  Button,
  cn,
  Dialog,
  DialogCancel,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@webforge/editor-ui";
import type { RewriteHow } from "@webforge/engine";
import { plural, t } from "@webforge/i18n";
import { useId, useRef } from "react";
import {
  type AssistantErrorCode,
  type AssistantStatus,
  DRAFT_TEXT_MAX,
} from "../../shared/ipc/assistant.js";
import { type AwayReach, SiteConsent } from "./Consent.js";
import { errorMessage } from "./error-actions.js";

/** Where a rewrite has got to. */
export type RewriteState =
  /** This site hasn't been asked yet (ADR 0026 §4): its question first. */
  | { readonly step: "site"; readonly site: string; readonly reach: AwayReach }
  /** The person said no to this site. */
  | { readonly step: "denied" }
  | { readonly step: "writing" }
  | { readonly step: "draft"; readonly text: string }
  /** More text selected than a draft takes. */
  | { readonly step: "too-long" }
  | {
      readonly step: "failed";
      readonly error: AssistantErrorCode;
      /** Where requests went, for the message (5.20): OpenRouter, or another server. */
      readonly provider?: AssistantStatus["provider"] | undefined;
    };

/** Props of {@link RewriteDialog}. */
export type RewriteDialogProps = {
  readonly open: boolean;
  readonly how: RewriteHow;
  /** The selected text. */
  readonly original: string;
  /** Whether there is a suggestion, and using it loses formatting the selection has. */
  readonly loses: boolean;
  readonly state: RewriteState;
  readonly onSiteAnswer: (allowed: boolean) => void;
  readonly onUse: (text: string) => void;
  readonly onAgain: () => void;
  readonly onCancel: () => void;
};

/** The person's text and the suggestion, each in a box that scrolls by itself. */
const BOX =
  "m-0 max-h-64 overflow-y-auto whitespace-pre-wrap rounded-md border border-border p-2 text-sm outline-none [overflow-wrap:anywhere] focus-visible:focus-ring";

/**
 * The assistant's rewrite of selected text (G25a, #873), for review: the person's text and the
 * suggestion side by side, with *Use This*, *Try Again* and *Cancel*. Nothing changes until they
 * use it. Asks this site's question first if it hasn't been asked (ADR 0026 §4).
 */
export function RewriteDialog(props: RewriteDialogProps) {
  const { state } = props;
  const id = useId();
  const footer = useRef<HTMLDivElement>(null);
  const message =
    state.step === "denied"
      ? t("assistant.siteDenied")
      : state.step === "too-long"
        ? plural("assistant.rewrite.tooLong", DRAFT_TEXT_MAX)
        : state.step === "failed"
          ? errorMessage(state.error, state.provider)
          : undefined;
  return (
    <Dialog
      open={props.open}
      onOpenChange={(next) => {
        if (!next) props.onCancel();
      }}
    >
      <DialogContent
        className="sm:max-w-2xl"
        onOpenAutoFocus={(event) => {
          // On its buttons, not on the person's text, which only takes the focus to be scrolled.
          const first = footer.current?.querySelector("button");
          if (state.step === "site" || first == null) return;
          event.preventDefault();
          first.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t("assistant.rewrite.title")}</DialogTitle>
          <DialogDescription>
            {t("assistant.rewrite.description", {
              how: t(`canvas.richText.rewrite.${props.how}`),
            })}
          </DialogDescription>
        </DialogHeader>
        {state.step === "site" ? (
          <SiteConsent site={state.site} reach={state.reach} onAnswer={props.onSiteAnswer} />
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            <section aria-labelledby={`${id}-original`} className="flex min-w-0 flex-col gap-1">
              <h3 id={`${id}-original`} className="m-0 text-xs font-semibold text-muted-foreground">
                {t("assistant.rewrite.original")}
              </h3>
              {/* Each box takes the focus, so the keyboard can scroll a long text (axe). */}
              <p
                // biome-ignore lint/a11y/noNoninteractiveTabindex: a text that scrolls
                tabIndex={0}
                className={cn(BOX, "text-muted-foreground")}
              >
                {props.original}
              </p>
            </section>
            <section
              aria-labelledby={`${id}-suggestion`}
              aria-busy={state.step === "writing"}
              className="flex min-w-0 flex-col gap-1"
            >
              <h3 id={`${id}-suggestion`} className="m-0 text-xs font-semibold">
                {t("assistant.rewrite.suggestion")}
              </h3>
              <p
                role={message === undefined ? undefined : "alert"}
                tabIndex={0}
                className={cn(BOX, "min-h-16")}
              >
                {state.step === "draft"
                  ? state.text
                  : state.step === "writing"
                    ? t("assistant.rewrite.writing")
                    : message}
              </p>
            </section>
          </div>
        )}
        {props.loses ? (
          <p className="m-0 text-xs text-muted-foreground">{t("assistant.rewrite.formatting")}</p>
        ) : null}
        <DialogFooter ref={footer}>
          {state.step === "draft" || state.step === "failed" || state.step === "denied" ? (
            <Button variant="outline" onClick={props.onAgain}>
              {t("assistant.rewrite.again")}
            </Button>
          ) : null}
          <DialogCancel onClick={props.onCancel}>{t("assistant.rewrite.cancel")}</DialogCancel>
          {state.step === "draft" ? (
            <Button onClick={() => props.onUse(state.text)}>{t("assistant.rewrite.use")}</Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
