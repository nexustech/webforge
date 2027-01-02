import { cn } from "@webforge/editor-ui";
import { formatNumber, t } from "@webforge/i18n";
import { CloudUploadIcon, DownloadIcon, ListChecksIcon, PlayIcon } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";
import type { AppApi } from "../../shared/ipc/app.js";
import { TITLE_BAR_HEIGHT } from "../../shared/title-bar.js";
import { AppMenu } from "./AppMenu.js";
import { CommandBox } from "./CommandBox.js";
import { CommandButton, CommandButtonRoom } from "./CommandButton.js";
import { useCommandRegistry, useCommands } from "./command-context.js";
import { COMMAND_IDS } from "./command-ids.js";
import { syncNativeMenus } from "./native-menus.js";
import { REGION_ATTRIBUTE } from "./regions.js";
import { useFitLevel } from "./toolbar-fit.js";

/** Props of {@link TitleBar}. */
export type TitleBarProps = {
  readonly siteName: string;
  /** The second row, a `ToolRow`: the editor's. The start screen has none. */
  readonly tools?: ReactNode;
  /**
   * The system's menu bar, to show the menus in instead of the title bar (macOS, LF-13); the title
   * bar's own when left out.
   */
  readonly menuBar?: Pick<AppApi, "setNativeMenus" | "onRunCommand"> | undefined;
  /** Opens Help searching a query: Search Commands' suggestion when nothing matches (#1938). */
  readonly searchHelp?: ((query: string) => void) | undefined;
};

/** Areas the window controls cover; buttons and fields there must stay clickable. */
const NO_DRAG = "[-webkit-app-region:no-drag]";

/**
 * What the first row gives up as its room runs out, a step at a time (#3080): Site Check's words,
 * its number still showing, then the command box's shortcut and some of its width.
 */
const FIT = { words: 1, box: 2 } as const;

/**
 * The command box's least width, room for its icon, a short site name and its shortcut (#1166);
 * then, without the shortcut, for as much of the name: 91 px, so three digits to fix fit too.
 */
const LEAST_BOX = "min-w-40";
const LEAST_COMPACT_BOX = "min-w-26";

/** More to fix than a site is likely to have: the widest number the row keeps room for. */
const MOST_TO_FIX = 999;

/**
 * The top of the window (UI1, LF-13, UR-16): one part of it, in two rows at most.
 *
 * - The title bar itself, 40 px ({@link TITLE_BAR_HEIGHT}): the app menu, the command box with the
 *   site's name, then what's done with the whole site: Site Check, Preview, Export and Publish.
 * - `tools`, the editor's second row: what's done as the page is edited.
 *
 * It has one form, at every width: its menus' titles and its buttons' words always show, and only
 * the command box gives way. So a control added to it must leave `LEAST_SPARE` over at the least
 * room there is (`e2e/app/fits.ts`), or go in a menu instead (UI rules §1). The one exception is
 * at 150% text on a small laptop, which has less room than that (product owner, 2 Jan 2027, #3080):
 * there Site Check's words go first, then the command box's shortcut ({@link FIT}). No control goes.
 *
 * Site Check shows what most needs doing, Publish is the one filled button (#1009). A button shows
 * once its command is registered: the start screen has none of them.
 *
 * The first row's empty parts drag the window. The native window controls (Windows, Linux) or
 * traffic lights (macOS) are drawn over it by Electron; its padding keeps them clear, using the
 * Window Controls Overlay area the window reports.
 */
export function TitleBar({ siteName, tools, menuBar, searchHelp }: TitleBarProps) {
  const registry = useCommandRegistry();
  useEffect(
    () => (menuBar === undefined ? undefined : syncNativeMenus(registry, menuBar)),
    [registry, menuBar],
  );
  // The row's content is measured inside the bar's padding: what runs past it is in the padding,
  // so the bar's own scroll width doesn't show it (#3080).
  const row = useRef<HTMLDivElement>(null);
  const fit = useFitLevel(row, FIT.box);
  return (
    <header {...{ [REGION_ATTRIBUTE]: "" }} className="shrink-0 select-none">
      <div
        data-slot="title-bar"
        // As tall as the native window controls, whatever the type scale makes a rem (#484).
        style={{ height: TITLE_BAR_HEIGHT }}
        className="flex border-b border-border-strong bg-titlebar pr-[max(calc(100vw-env(titlebar-area-x,0px)-env(titlebar-area-width,100vw)),4px)] pl-[max(env(titlebar-area-x,0px),4px)] [-webkit-app-region:drag]"
      >
        {/* The window's heading for screen readers; the window title says the same. */}
        <h1 className="sr-only">{t("app.name")}</h1>
        {/* The menus, the command box, then the four buttons, whose group has the last four columns
            as its own. Only the command box's column stretches. */}
        <div
          ref={row}
          data-slot="title-bar-row"
          className="grid min-w-0 flex-1 grid-cols-[auto_1fr_repeat(4,auto)] items-center"
        >
          {menuBar === undefined ? (
            <div className={`row-start-1 mr-0.5 flex shrink-0 items-center ${NO_DRAG}`}>
              <AppMenu />
            </div>
          ) : null}
          {/* No narrower than the command box's least, which would otherwise spill over the buttons
              either side of it (#1166). */}
          <div
            className={cn(
              "col-start-2 row-start-1 mr-0.5 flex justify-center",
              fit >= FIT.box ? LEAST_COMPACT_BOX : LEAST_BOX,
            )}
          >
            <div className={`flex w-full max-w-md justify-center ${NO_DRAG}`}>
              <CommandBox siteName={siteName} searchHelp={searchHelp} compact={fit >= FIT.box} />
            </div>
          </div>
          {fit >= FIT.box ? null : <SiteCheckRoom compact={fit >= FIT.words} />}
          {/* biome-ignore lint/a11y/useSemanticElements: a toolbar of buttons, not a form group. */}
          <div
            role="group"
            aria-label={t("shell.actions")}
            // Touching: each button's own padding keeps their icons apart.
            className={`col-span-4 col-start-3 row-start-1 grid grid-cols-subgrid items-center ${NO_DRAG}`}
          >
            {/* What Site Check found, "5 to fix": it opens the panel (#1009). */}
            <CommandButton
              commandId={COMMAND_IDS.siteCheck}
              icon={<ListChecksIcon />}
              compact={fit >= FIT.words}
            />
            <CommandButton
              commandId={COMMAND_IDS.preview}
              icon={<PlayIcon className="text-info" />}
              text={t("shell.preview")}
            />
            <CommandButton
              commandId={COMMAND_IDS.exportSite}
              icon={<DownloadIcon className="text-success" />}
              text={t("shell.export")}
            />
            <CommandButton
              commandId={COMMAND_IDS.publish}
              icon={<CloudUploadIcon />}
              text={t("shell.publish")}
              variant="default"
            />
          </div>
        </div>
      </div>
      {tools}
    </header>
  );
}

/**
 * Unseen, and as wide as the command box's least with Site Check's button at its widest: across
 * both their columns, so together they're never narrower. Whether the row fits then rests on the
 * window's width and the text size, never on what Site Check found, and the bar doesn't change form
 * as a fault is fixed or found (#3080). What the button leaves of it, the command box has.
 */
function SiteCheckRoom({ compact }: { readonly compact: boolean }) {
  const present = useCommands().some(({ id }) => id === COMMAND_IDS.siteCheck);
  if (!present) return null;
  return (
    <div
      aria-hidden
      className="invisible col-span-2 col-start-2 row-start-1 flex h-0 min-w-max overflow-hidden"
    >
      <span className={cn("mr-0.5 shrink-0", LEAST_BOX)} />
      <CommandButtonRoom
        icon={<ListChecksIcon />}
        text={compact ? formatNumber(MOST_TO_FIX) : t("siteCheck.button.clear")}
      />
    </div>
  );
}
