import { Loading } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { createContext, type ReactNode, useContext, useSyncExternalStore } from "react";
import type { SiteWideConfirm } from "./confirm-site-wide.js";

/** What {@link useSavingFirst} reads of the window's site-wide confirmations. */
export type SavingFirst = Pick<SiteWideConfirm, "savingFirst" | "subscribe">;

const never = () => () => undefined;

/** The saving a place's bar already shows the note for: see {@link SavingFirstShownAbove}. */
const ShownAbove = createContext<SavingFirst | undefined>(undefined);

/**
 * Marks `children` as inside a place whose bar already shows {@link SavingFirstNote} for
 * `siteWide` (Theme Studio's): a note among them for the same says nothing, so the words aren't
 * shown twice. The control that waits still says why it's off.
 */
export function SavingFirstShownAbove({
  siteWide,
  children,
}: {
  readonly siteWide: SavingFirst;
  readonly children: ReactNode;
}) {
  return <ShownAbove.Provider value={siteWide}>{children}</ShownAbove.Provider>;
}
const notSaving = () => false;

/**
 * Whether a change waits while Version History saves a version first (4.6, #1949): the first
 * change of an opening that asks nothing, or one confirmed at a site-wide question. False when
 * given none: a colour field that isn't adding a colour.
 */
export function useSavingFirst(siteWide: SavingFirst | undefined): boolean {
  return useSyncExternalStore(
    siteWide?.subscribe ?? never,
    siteWide === undefined ? notSaving : () => siteWide.savingFirst(),
  );
}

/**
 * Says, in the area of the control that made it, that a change waits while a version of the site
 * is saved first (#1949, UI rules §8.1): editor-ui's `Loading`, so it shows only once the save has
 * taken `LOADING_DELAY_MS` (1 s), and its status is there from the start for a screen reader. One
 * for every place whose change waits: the Theme panel, Theme Studio, Add to Your Colours and the
 * Site panel. Nothing inside a place whose bar already says it ({@link SavingFirstShownAbove}).
 */
export function SavingFirstNote({
  siteWide,
  className,
}: {
  readonly siteWide: SavingFirst | undefined;
  /** Where it sits in its place: each lays it out in a row. */
  readonly className: string;
}) {
  const saving = useSavingFirst(siteWide);
  const above = useContext(ShownAbove);
  if (siteWide !== undefined && siteWide === above) return null;
  return (
    <Loading busy={saving} className={className}>
      {t("versionHistory.savingFirst")}
    </Loading>
  );
}
