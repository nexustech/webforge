import { ErrorText } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { useStore } from "zustand";
import type { OwnThemes } from "../editor/own-themes.js";
import { UnreadLine } from "../shell/UnreadLine.js";

/**
 * Where the person's own themes are listed, when they couldn't be read (#3162), or the list kept
 * before is damaged (#3165), which trying again wouldn't mend: a list without them looks as if they
 * had none. Nothing otherwise.
 */
export function OwnThemesUnread({
  ownThemes,
  className,
}: {
  readonly ownThemes: OwnThemes;
  readonly className?: string;
}) {
  const unread = useStore(ownThemes.store, ({ read }) => read === "failed");
  const damaged = useStore(ownThemes.store, (state) => state.damaged);
  if (!unread) {
    if (damaged === null) return null;
    return (
      <ErrorText
        role="alert"
        className={className}
        message={t(damaged === "kept" ? "theme.own.damaged" : "theme.own.newList")}
      />
    );
  }
  return (
    <UnreadLine
      className={className}
      message={t("theme.own.unread")}
      onReadAgain={() => void ownThemes.refresh()}
    />
  );
}
