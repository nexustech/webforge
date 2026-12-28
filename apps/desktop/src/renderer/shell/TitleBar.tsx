import { t } from "@webforge/i18n";
import { CloudUploadIcon, DownloadIcon, ListChecksIcon, PlayIcon } from "lucide-react";
import { type ReactNode, useEffect } from "react";
import type { AppApi } from "../../shared/ipc/app.js";
import { TITLE_BAR_HEIGHT } from "../../shared/title-bar.js";
import { AppMenu } from "./AppMenu.js";
import { CommandBox } from "./CommandBox.js";
import { CommandButton } from "./CommandButton.js";
import { useCommandRegistry } from "./command-context.js";
import { COMMAND_IDS } from "./command-ids.js";
import { syncNativeMenus } from "./native-menus.js";
import { REGION_ATTRIBUTE } from "./regions.js";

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
 * The top of the window (UI1, LF-13, UR-16): one part of it, in two rows at most.
 *
 * - The title bar itself, 40 px ({@link TITLE_BAR_HEIGHT}): the app menu, the command box with the
 *   site's name, then what's done with the whole site: Site Check, Preview, Export and Publish.
 * - `tools`, the editor's second row: what's done as the page is edited.
 *
 * It has one form, at every width: its menus' titles and its buttons' words always show, and only
 * the command box gives way. So a control added to it must leave `LEAST_SPARE` over at the least
 * room there is (`e2e/app/dialog-fit/round.ts`), or go in a menu instead (UI rules §1).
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
  return (
    <header {...{ [REGION_ATTRIBUTE]: "" }} className="shrink-0 select-none">
      <div
        data-slot="title-bar"
        // As tall as the native window controls, whatever the type scale makes a rem (#484).
        style={{ height: TITLE_BAR_HEIGHT }}
        className="flex items-center gap-0.5 border-b border-border-strong bg-titlebar pr-[max(calc(100vw-env(titlebar-area-x,0px)-env(titlebar-area-width,100vw)),4px)] pl-[max(env(titlebar-area-x,0px),4px)] [-webkit-app-region:drag]"
      >
        {/* The window's heading for screen readers; the window title says the same. */}
        <h1 className="sr-only">{t("app.name")}</h1>
        {menuBar === undefined ? (
          <div className={`flex shrink-0 items-center ${NO_DRAG}`}>
            <AppMenu />
          </div>
        ) : null}
        {/* No narrower than the search box's least, which would otherwise spill over the buttons
            either side of it (#1166). */}
        <div className="flex min-w-40 flex-1 justify-center">
          <div className={`flex w-full max-w-md justify-center ${NO_DRAG}`}>
            <CommandBox siteName={siteName} searchHelp={searchHelp} />
          </div>
        </div>
        {/* biome-ignore lint/a11y/useSemanticElements: a toolbar of buttons, not a form group. */}
        <div
          role="group"
          aria-label={t("shell.actions")}
          // Touching: each button's own padding keeps their icons apart.
          className={`flex shrink-0 items-center ${NO_DRAG}`}
        >
          {/* What Site Check found, "5 to fix": it opens the panel (#1009). */}
          <CommandButton commandId={COMMAND_IDS.siteCheck} icon={<ListChecksIcon />} />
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
      {tools}
    </header>
  );
}
