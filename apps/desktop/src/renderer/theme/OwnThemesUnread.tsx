import { t } from "@webforge/i18n";
import { useStore } from "zustand";
import type { OwnThemes } from "../editor/own-themes.js";
import { UnreadLine } from "../shell/UnreadLine.js";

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
    <UnreadLine
      className={className}
      message={t("theme.own.unread")}
      onReadAgain={() => void ownThemes.refresh()}
    />
  );
}
