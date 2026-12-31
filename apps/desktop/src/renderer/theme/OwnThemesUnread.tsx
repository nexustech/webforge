import { Button, cn } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { useStore } from "zustand";
import type { OwnThemes } from "../editor/own-themes.js";

/**
 * Where the person's own themes are listed, when they couldn't be read (#3162): a list without them
 * looks as if they had none. Nothing otherwise.
 */
export function OwnThemesUnread({
  ownThemes,
  className,
}: {
  readonly ownThemes: OwnThemes;
  readonly className?: string;
}) {
  const unread = useStore(ownThemes.store, ({ read }) => read === "failed");
  if (!unread) return null;
  return (
    <div className={cn("flex items-start gap-2 text-xs", className)}>
      <p role="alert" className="m-0 min-w-0 flex-1 py-1 text-destructive-text">
        {t("theme.own.unread")}
      </p>
      <Button type="button" size="sm" variant="outline" onClick={() => void ownThemes.refresh()}>
        {t("theme.own.readAgain")}
      </Button>
    </div>
  );
}
