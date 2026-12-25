import {
  Button,
  cn,
  FileName,
  Input,
  LiveEmptyState,
  Loading,
  WithTooltip,
} from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { PinIcon, SearchIcon, XIcon } from "lucide-react";
import { useId, useState } from "react";
import type { RecentSite } from "../../shared/ipc-contract.js";

/** Props of {@link RecentSites}. */
export type RecentSitesProps = {
  /** The list as main gives it: pinned sites first, then the rest, newest first. */
  readonly sites: readonly RecentSite[];
  /** Formats when each was opened or edited. */
  readonly locale?: string | undefined;
  readonly onOpen: (site: RecentSite) => void;
  readonly onPin: (site: RecentSite, pinned: boolean) => void;
  readonly onRemove: (site: RecentSite) => void;
  /** Whether a site is being opened (#1745): the cards wait, dimmed, but for the one opening. */
  readonly busy?: boolean;
  /** The site whose card was pressed, while it opens: its card says so after a second. */
  readonly opening?: string | undefined;
};

/** Whether `site`'s name, file or folder contains every word of `query`, ignoring case. */
function matchesSearch(site: RecentSite, query: string): boolean {
  const words = query.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const text = `${site.name} ${site.fileName} ${site.folder}`.toLocaleLowerCase();
  return words.every((word) => text.includes(word));
}

/**
 * Where a recent site's file is, on one line (#1767): its folder, then its file. The folder is cut
 * first; only when the file's name doesn't fit alone is it cut too, in the middle, keeping its
 * `.wforge` ({@link FileName}), as UI rules §1 asks. Whole in the card's tooltip while it's cut;
 * the card's name holds it whole for a screen reader.
 */
function PlaceOf({ site }: { readonly site: RecentSite }) {
  return (
    <span className="flex min-w-0 text-sm text-muted-foreground">
      {site.folder === "" ? (
        <FileName name={site.fileName} />
      ) : (
        <>
          {/* Takes what the file leaves, down to its first letters and the ellipsis. */}
          <span className="min-w-[3ch] truncate">{site.folder}</span>
          <span className="shrink-0 whitespace-pre"> › </span>
          {/* Never shrinks for the folder; cut in its middle only past the room the folder's
                first letters and the › leave it. */}
          <FileName name={site.fileName} className="max-w-[calc(100%-5ch)] shrink-0" />
        </>
      )}
    </span>
  );
}

/** Where a recent site's file is, whole: its folder, then its file. */
const placeOf = (site: RecentSite) =>
  site.folder === "" ? site.fileName : `${site.folder} › ${site.fileName}`;

/**
 * The start screen's Recent sites (F-SITE-2, LF-10): a search over them, and a card each, with a
 * picture of its home page (#1175), name, folder and file, and when it was last edited, and buttons
 * beside them to pin it to the top or take it off the list. A card opens its site; one whose file is gone can't.
 */
export function RecentSites({
  sites,
  locale,
  onOpen,
  onPin,
  onRemove,
  busy = false,
  opening,
}: RecentSitesProps) {
  const [query, setQuery] = useState("");
  const searchId = useId();
  const when = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });
  const shown = sites.filter((site) => matchesSearch(site, query));
  return (
    <div className="flex flex-col gap-4">
      <div className="relative">
        <SearchIcon
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <Input
          id={searchId}
          type="search"
          aria-label={t("site.start.search")}
          placeholder={t("site.start.search")}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          className="h-10 pl-9 text-base"
        />
      </div>
      <LiveEmptyState empty={shown.length === 0}>
        {t("site.start.noMatch", { query: query.trim() })}
      </LiveEmptyState>
      {shown.length === 0 ? null : (
        <ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(16rem,1fr))] gap-4 p-0">
          {shown.map((site) => (
            <li
              key={site.id}
              // While one opens, the others wait, dimmed (#1745).
              className={cn("relative", busy && site.id !== opening && "opacity-60")}
              aria-busy={site.id === opening || undefined}
            >
              {/* One tooltip for the card, while its name or its place is cut: the name, then
                  where it is, whole. On pointing at it, and on the keyboard's focus, which
                  reaches the card and not the text (#1731, UI rules §8.4). */}
              <WithTooltip
                tooltip={`${site.name}
${placeOf(site)}`}
                whenCut
              >
                <button
                  type="button"
                  className="flex w-full flex-col overflow-hidden rounded-md border border-border bg-panel text-left hover:border-border-strong focus-visible:focus-ring disabled:opacity-60"
                  // biome-ignore lint/plugin/no-bare-disabled: the card itself says its file is missing, and what to do.
                  disabled={site.missing}
                  onClick={() => onOpen(site)}
                >
                  {site.thumbnail === null ? (
                    <span className="aspect-video w-full bg-muted" aria-hidden />
                  ) : (
                    <img
                      src={site.thumbnail}
                      alt=""
                      className="aspect-video w-full object-cover object-top"
                    />
                  )}
                  {/* Room on the right for Pin and Remove, which sit beside the text, never on the
                    picture (#1175). */}
                  <span className="flex flex-col gap-1 p-3 pr-20">
                    {/* One line, so the cards stay one height in the grid; whole in the card's
                      tooltip while it's cut, and in the card's name (#1767). */}
                    <span className="truncate text-base font-medium">{site.name}</span>
                    <PlaceOf site={site} />
                    <span className="truncate text-sm text-muted-foreground">
                      {site.missing
                        ? t("site.start.missing")
                        : site.lastEdited === null
                          ? t("site.start.opened", { when: when.format(new Date(site.lastOpened)) })
                          : t("site.start.edited", {
                              when: when.format(new Date(site.lastEdited)),
                            })}
                    </span>
                  </span>
                </button>
              </WithTooltip>
              {/* Said on the card once opening takes a while (#1745): a quick open shows nothing
                  flash past. The screen waits, inert, so the start screen says it to a screen
                  reader too, from outside it. */}
              {site.id === opening ? (
                <Loading className="absolute inset-x-0 top-0 aspect-video justify-center rounded-t-md bg-panel/85">
                  {t("site.start.opening")}
                </Loading>
              ) : null}
              <span className="absolute right-1 bottom-1 flex gap-0.5">
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className={cn(site.pinned && "text-primary")}
                  // A toggle (APG): its name stays "Pin …", and pressed says it's pinned; the
                  // tooltip says what a click does.
                  aria-pressed={site.pinned}
                  aria-label={t("site.start.pin", { name: site.name })}
                  tooltip={t(site.pinned ? "site.start.unpin" : "site.start.pinTip", {
                    name: site.name,
                  })}
                  onClick={() => onPin(site, !site.pinned)}
                >
                  {/* Filled while pinned, so the pin is seen at a glance (LF-10). */}
                  <PinIcon className={site.pinned ? "fill-current" : undefined} />
                </Button>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label={t("site.start.remove", { name: site.name })}
                  tooltip={t("site.start.remove", { name: site.name })}
                  onClick={() => onRemove(site)}
                >
                  <XIcon />
                </Button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
