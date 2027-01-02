import { plural, t } from "@webforge/i18n";
import type { RefusedFiles } from "../../shared/refused-files.js";
import { BuildReportList } from "../editor/BuildReportList.js";

/** What's said over the pages and documents listed. */
function listTitle({ pages, documents }: RefusedFiles): string {
  if (documents === 0) return plural("publish.live.stillThere.pages", pages);
  if (pages === 0) return plural("publish.live.stillThere.documents", documents);
  return plural("publish.live.stillThere.pagesAndDocuments", pages + documents);
}

/**
 * What the web host refused to remove, in *Your site is live* (#3197): the pages and documents
 * visitors may still open, each by its address, how many other files there are, and what happens next.
 */
export function RefusedFilesNote({ refused }: { readonly refused: RefusedFiles }) {
  const { pages, documents, others, listed } = refused;
  return (
    <>
      {listed.length > 0 && (
        <BuildReportList
          title={listTitle(refused)}
          issues={listed.map(({ address, title }) =>
            title === undefined ? address : t("publish.live.stillThere.page", { title, address }),
          )}
          more={pages + documents - listed.length}
          // Room for a title of two lines, and for a page with a long name and address, whole.
          leastHeight="min-h-36"
        />
      )}
      {others > 0 && (
        <p>
          {plural(
            listed.length > 0
              ? "publish.live.stillThere.othersToo"
              : "publish.live.stillThere.others",
            others,
          )}
        </p>
      )}
      <p>{t("publish.live.stillThere.next")}</p>
    </>
  );
}
