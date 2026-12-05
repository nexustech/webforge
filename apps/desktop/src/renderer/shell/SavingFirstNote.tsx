import { Loading } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { useSyncExternalStore } from "react";
import type { SiteWideConfirm } from "./confirm-site-wide.js";

/** What {@link useSavingFirst} reads of the window's site-wide confirmations. */
export type SavingFirst = Pick<SiteWideConfirm, "savingFirst" | "subscribe">;

/**
 * The site-wide confirmations' saving state, where they give it (#1949): a panel or a field takes
 * them with both parts optional, as stories and tests leave them out.
 */
export function savingFirstOf(siteWide: Partial<SavingFirst> | undefined): SavingFirst | undefined {
  const savingFirst = siteWide?.savingFirst;
  const subscribe = siteWide?.subscribe;
  return savingFirst === undefined || subscribe === undefined
    ? undefined
    : { savingFirst, subscribe };
}

const never = () => () => undefined;
const notSaving = () => false;

/**
 * Whether a change waits while Version History saves a version first (4.6, #1949): the first
 * change of an opening that asks nothing, or one confirmed at a site-wide question. False without
 * the confirmations (a story, a test).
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
 * Site panel.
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
  return (
    <Loading busy={saving} className={className}>
      {t("versionHistory.savingFirst")}
    </Loading>
  );
}
