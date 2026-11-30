import { cn, Loading } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { useSiteOpeningShown } from "./open-site.js";

/** The notice's look, once it shows: a small pill that stands out from what it's over. */
const PILL =
  "pointer-events-none z-50 flex-row rounded-full border border-border bg-panel px-4 py-2 text-foreground shadow-md";

/**
 * Says a site is opening once it has gone on for the editor's one delay (#1745), in the start
 * screen and the editor alike: a second File › Open meanwhile does nothing, and this says why.
 * It's a status from the start, so a screen reader hears it. `name` names the site, for the start
 * screen's card, which draws it on itself, so then it's for a screen reader only.
 */
export function SiteOpeningNotice({
  className,
  name,
}: {
  /** Where it shows, over what. */
  readonly className: string;
  /** The recent site whose card was pressed, if one was. */
  readonly name?: string | undefined;
}) {
  const busy = useSiteOpeningShown();
  return (
    <Loading busy={busy} className={name === undefined ? cn(PILL, className) : "sr-only"}>
      {name === undefined ? t("site.start.openingSite") : t("site.start.openingNamed", { name })}
    </Loading>
  );
}
