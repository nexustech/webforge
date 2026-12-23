import { Button, TourCard } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import type { EditorSession } from "../editor/editor-session.js";
import type { TipId } from "../editor/first-tips.js";
import { REGION_ATTRIBUTE } from "../shell/regions.js";
import { TIP_ANCHORS } from "./tips.js";

/** Props of {@link TipCard}. */
export type TipCardProps = {
  /** The tip shown. */
  readonly tip: TipId;
  /** *Got it*, or Esc. */
  readonly dismiss: () => void;
  /** What's selected, for the first selection's tip, which points at it. */
  readonly session: Pick<EditorSession, "ui">;
};

/**
 * The first-time tip shown (OB-4): a card as the tour's are, beside its place or centred,
 * closed with *Got it* or Esc. It leaves the focus where it is, and is read out as it appears; F6
 * reaches it.
 */
export function TipCard({ tip, dismiss, session }: TipCardProps) {
  const anchor = TIP_ANCHORS[tip];
  return (
    <TourCard
      // A part of the window F6 moves to (5.5), as the panels are.
      {...{ [REGION_ATTRIBUTE]: "" }}
      title={t(`tip.${tip}.title`)}
      step={t("tip.label")}
      anchor={
        anchor === undefined
          ? undefined
          : () => anchor(document, session.ui.getState().nodeId ?? null)
      }
      focusKey={tip}
      // Shown as the person works: it never takes the focus from what they're doing.
      takeFocus={false}
      onEscape={dismiss}
      actions={
        <Button size="sm" onClick={dismiss}>
          {t("tip.gotIt")}
        </Button>
      }
    >
      <p className="m-0">{t(`tip.${tip}.text`)}</p>
    </TourCard>
  );
}
