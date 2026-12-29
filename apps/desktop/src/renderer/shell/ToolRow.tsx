import { t } from "@webforge/i18n";
import { Redo2Icon, Undo2Icon } from "lucide-react";
import type { ReactNode } from "react";
import { CommandButton } from "./CommandButton.js";
import { COMMAND_IDS } from "./command-ids.js";
import { PhonePreviewCue } from "./PhonePreviewCue.js";
import { RetryingBoundary } from "./RetryingBoundary.js";

/** Props of {@link ToolRow}. */
export type ToolRowProps = {
  /** The save status ("Saved", "Saving…"), contributed by autosave (1.6). */
  readonly saveStatus?: ReactNode;
  /** The Design | Content switch, with Advanced mode's mark beside it. */
  readonly modes?: ReactNode;
  /** Whether an AI app is connected (F-AI-1, 4.9), contributed by AI apps: nothing while none is. */
  readonly aiStatus?: ReactNode;
  /** The canvas toolbar, which fits itself to the room the rest leaves. */
  readonly canvasTools?: ReactNode;
};

/**
 * The title bar's second row (UR-16): Undo and Redo, the save status, Design | Content, the marks of
 * what's on, then the canvas toolbar in the rest. The start screen has none.
 *
 * Nothing that comes, goes or changes its words by itself is before Undo, Redo or Design | Content,
 * so none of them moves from under the pointer (#2846): the save status keeps the width of its
 * longest words, and the AI apps' mark, which shows as an app connects, is last of the three.
 *
 * An error in the canvas toolbar shows in its place, the rest of the row and the window as they were
 * (R3): it's no longer inside the canvas's own boundary.
 */
export function ToolRow({ saveStatus, modes, aiStatus, canvasTools }: ToolRowProps) {
  return (
    <div
      data-slot="tool-row"
      className="flex h-9 shrink-0 items-center border-b border-border-strong bg-toolbar pl-1 text-foreground"
    >
      {/* biome-ignore lint/a11y/useSemanticElements: a toolbar of buttons, not a form group. */}
      <div
        role="group"
        aria-label={t("shell.editingTools")}
        className="flex shrink-0 items-center gap-0.5"
      >
        <CommandButton commandId={COMMAND_IDS.undo} icon={<Undo2Icon />} />
        <CommandButton commandId={COMMAND_IDS.redo} icon={<Redo2Icon />} />
        {saveStatus}
        {modes}
        <PhonePreviewCue />
        {aiStatus}
      </div>
      {canvasTools === undefined ? null : (
        <>
          <div className="ml-1.5 h-5 w-px shrink-0 bg-border-strong" aria-hidden />
          <div className="h-full min-w-0 flex-1">
            <RetryingBoundary
              line
              message={t("canvasToolbar.error.message")}
              actionLabel={t("canvasToolbar.error.reload")}
            >
              {canvasTools}
            </RetryingBoundary>
          </div>
        </>
      )}
    </div>
  );
}
