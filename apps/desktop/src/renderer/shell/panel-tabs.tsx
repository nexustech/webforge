import {
  Button,
  EmptyState,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  WithTooltip,
} from "@webforge/editor-ui";
import { type MessageKey, t } from "@webforge/i18n";
import {
  type LucideIcon,
  PanelBottomCloseIcon,
  PanelBottomOpenIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
  PanelRightCloseIcon,
  PanelRightOpenIcon,
  SearchIcon,
} from "lucide-react";
import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from "react";
import type { Preferences } from "../../shared/ipc-contract.js";
import { useCommandRegistry } from "./command-context.js";
import { COMMAND_IDS } from "./command-ids.js";
import { withShortcut } from "./commands.js";
import type { Side } from "./narrow-window.js";
import { PanelErrorBoundary } from "./PanelErrorBoundary.js";
import { usePanelRegistry, usePanels } from "./panel-context.js";
import { type Panel, type PanelSlot, panelsInSlot } from "./panels.js";
import { REGION_ATTRIBUTE } from "./regions.js";
import { useFitLevel } from "./toolbar-fit.js";

/**
 * How much more room than its names needed a folded tab strip must have before it shows them
 * again, so a column dragged back and forth across the point doesn't flicker (#1781). More than
 * the strip's search button takes (28 px and its 4 px margin), which comes and goes with the shown
 * panel's search field: a selection, or another tab, mustn't flip the strip either.
 */
const TAB_UNFOLD_MARGIN_PX = 40;

/** The slots each part of the window shows as tabs, top slot first. */
export const SLOTS = {
  left: ["left.top", "left.bottom"],
  /** Under the left column's tabs, shown at the same time (ADR 0011). */
  leftLower: ["left.lower"],
  right: ["right.top", "right.bottom"],
  drawer: ["drawer"],
} as const satisfies Record<string, readonly PanelSlot[]>;

/** The slots in each collapsible part of the window. */
export const AREAS = {
  left: [...SLOTS.left, ...SLOTS.leftLower],
  right: SLOTS.right,
  drawer: SLOTS.drawer,
} as const satisfies Record<string, readonly PanelSlot[]>;

/** What a collapsible part's own buttons do (#1412): its command, and what each button is named. */
type AreaButtons = {
  readonly command: string;
  readonly hide: { readonly name: MessageKey; readonly icon: LucideIcon };
  readonly show: { readonly name: MessageKey; readonly icon: LucideIcon };
};

/**
 * The buttons on each collapsible part (#1412): one on its tabs that folds it, pointing the way it
 * folds, and one where it was that opens it again. Each runs the title bar's command, so its
 * button, the Panels menu's tick and the saved layout stay in step.
 */
const AREA_BUTTONS = {
  left: {
    command: COMMAND_IDS.toggleLeftPanels,
    hide: { name: "panels.hideLeft", icon: PanelLeftCloseIcon },
    show: { name: "panels.showLeft", icon: PanelLeftOpenIcon },
  },
  right: {
    command: COMMAND_IDS.toggleRightPanels,
    hide: { name: "panels.hideRight", icon: PanelRightCloseIcon },
    show: { name: "panels.showRight", icon: PanelRightOpenIcon },
  },
  drawer: {
    command: COMMAND_IDS.toggleDrawer,
    hide: { name: "panels.hideDrawer", icon: PanelBottomCloseIcon },
    show: { name: "panels.showDrawer", icon: PanelBottomOpenIcon },
  },
} as const satisfies Record<keyof typeof AREAS, AreaButtons>;

/** What {@link AreaButton} names its element with: `left-hide`, `drawer-show`. */
const AREA_BUTTON_ATTRIBUTE = "data-area-button";

/** The area button `id` (`left-show`), as a selector. */
export const areaButton = (id: string) => `[${AREA_BUTTON_ATTRIBUTE}="${id}"]`;

/** What a panel's tab is marked with: the panel's id. */
const PANEL_TAB_ATTRIBUTE = "data-panel-tab";

/** Panel `id`'s tab, as a selector. */
export const panelTab = (id: string) => `[${PANEL_TAB_ATTRIBUTE}="${CSS.escape(id)}"]`;

/**
 * What to focus once the window's parts have folded or opened, as a selector: the area button that
 * undoes the one just pressed, which was hidden with its part or removed with its strip (#1412), or
 * the tab of the panel a strip's button opened, as that button goes with its strip (#1742; lost to
 * the page since #1166).
 */
export const RefocusContext = createContext<(target: string) => void>(() => {});

/**
 * The button that folds (`hide`) or opens (`show`) part `area` of the window (#1412), named for
 * what it does, its tooltip with the command's shortcut from the standard: "Hide Left Panels
 * (Ctrl+Alt+B)".
 */
export function AreaButton({
  area,
  action,
}: {
  readonly area: keyof typeof AREA_BUTTONS;
  readonly action: "hide" | "show";
}) {
  const registry = useCommandRegistry();
  const refocusAfter = useContext(RefocusContext);
  const { command } = AREA_BUTTONS[area];
  const { name: key, icon: Icon } = AREA_BUTTONS[area][action];
  const name = t(key);
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      aria-label={name}
      tooltip={withShortcut(name, command)}
      {...{ [AREA_BUTTON_ATTRIBUTE]: `${area}-${action}` }}
      onClick={() => {
        refocusAfter(areaButton(`${area}-${action === "hide" ? "show" : "hide"}`));
        registry.run(command);
      }}
    >
      <Icon />
    </Button>
  );
}

/**
 * A panel's tab that shows only its icon (#898): named by its title, which its tooltip shows too,
 * over what the panel is for. The tooltip opens on hover and on the keyboard's focus.
 */
function IconTab({
  panel,
  icon: Icon,
}: {
  readonly panel: Panel;
  readonly icon: NonNullable<Panel["icon"]>;
}) {
  return (
    <Tooltip>
      {/* The tab outside, the tooltip's trigger inside: each sets `data-state`, and the tab's
          ("active") must win, as the tab's look follows it. */}
      <TabsTrigger
        value={panel.id}
        asChild
        className="px-2 [&_svg]:size-4"
        {...{ [PANEL_TAB_ATTRIBUTE]: panel.id }}
      >
        <TooltipTrigger aria-label={panel.title}>
          <Icon />
        </TooltipTrigger>
      </TabsTrigger>
      {/* The tab is named by its title already: what the panel is for alone describes it. */}
      <TooltipContent side="bottom" className="max-w-56" aria-label={panel.description}>
        <p className="font-semibold">{panel.title}</p>
        {panel.description === undefined ? null : (
          <p className="text-muted-foreground">{panel.description}</p>
        )}
      </TooltipContent>
    </Tooltip>
  );
}

/**
 * The panels of some slots as tabs, one shown at a time, or an empty state when no area has put a
 * panel there yet. A side column shows its top slot's panels first, then its bottom slot's. With
 * `iconTabs`, a tab whose panel has an icon shows only that, with a tooltip (#898): the left
 * column's three titles didn't fit its width. With `"when-narrow"`, only once the names don't fit
 * beside the strip's buttons, as the right column's didn't at its narrowest (#1781). `start` and
 * `end` go at the tab strip's ends: the button that folds the part (#1412).
 */
export function PanelTabs({
  slots,
  editorLevel,
  iconTabs = false,
  start,
  end,
}: {
  readonly slots: readonly PanelSlot[];
  readonly editorLevel: Preferences["editorLevel"];
  readonly iconTabs?: boolean | "when-narrow";
  readonly start?: ReactNode;
  readonly end?: ReactNode;
}) {
  const registry = usePanelRegistry();
  const registered = usePanels();
  const panels = slots.flatMap((slot) => panelsInSlot(registered, slot, editorLevel));
  // The tab the person chose stays chosen while panels come and go; the first one otherwise.
  const [chosen, setChosen] = useState<string | null>(null);
  // A panel brought to the front by an action elsewhere, such as the canvas's + opening Add.
  useEffect(
    () =>
      registry.onShow((id) => {
        const shown = slots.flatMap((slot) => panelsInSlot(registry.list(), slot, editorLevel));
        if (shown.some((panel) => panel.id === id)) setChosen(id);
      }),
    [registry, slots, editorLevel],
  );
  // The tabs' root, in state: a new one (the column emptied and filled again) is watched anew.
  const [tabs, setTabs] = useState<HTMLDivElement | null>(null);
  const first = panels[0];
  const activeId = (panels.find((panel) => panel.id === chosen) ?? first)?.id;
  // The shown panel's search field, while it has one (the Edit panel's shows with a selection):
  // the strip's magnifier focuses it (LF-5), and is there only then.
  const [search, setSearch] = useState<HTMLInputElement | null>(null);
  // The tabs' list, measured for whether its names fit (#1781): level 1 is icons.
  const list = useRef<HTMLDivElement>(null);
  const folded =
    useFitLevel(list, iconTabs === "when-narrow" ? 1 : 0, {
      content: panels.map((panel) => panel.title).join("\n"),
      // The search button, beside the list, narrows it as it comes: fitted in that render, before
      // paint, so the names never run under it for a frame (#1781, #2488).
      shown: search === null ? "" : "search",
      margin: TAB_UNFOLD_MARGIN_PX,
    }) === 1;
  const icons = iconTabs === true || folded;
  useEffect(() => {
    if (tabs === null || activeId === undefined) return;
    // Watching the shown panel only, and looking at most once a frame: a drag in Layers or typing
    // in the Edit panel changes it often (#421 review). The tabs' own children are watched too, so
    // a panel's content replaced while its tab stays shown is followed (#425 review).
    let frame = 0;
    let content: Element | null = null;
    const inner = new MutationObserver(() => later());
    const find = () =>
      setSearch(content?.querySelector<HTMLInputElement>('input[type="search"]') ?? null);
    const later = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(find);
    };
    const follow = () => {
      const next = tabs.querySelector(
        `:scope > [data-slot="tabs-content"][data-panel="${CSS.escape(activeId)}"]`,
      );
      if (next !== content) {
        inner.disconnect();
        content = next;
        if (content !== null) inner.observe(content, { childList: true, subtree: true });
      }
      later();
    };
    const outer = new MutationObserver(follow);
    outer.observe(tabs, { childList: true });
    follow();
    find();
    return () => {
      cancelAnimationFrame(frame);
      outer.disconnect();
      inner.disconnect();
    };
  }, [tabs, activeId]);
  if (first === undefined) {
    return <EmptyState className="h-full justify-center bg-panel">{t("panels.empty")}</EmptyState>;
  }
  const active = panels.find((panel) => panel.id === chosen) ?? first;
  return (
    <Tabs ref={setTabs} value={active.id} onValueChange={setChosen} className="h-full">
      <div className="flex shrink-0 items-center bg-tabs">
        {start === undefined ? null : <div className="ml-1 flex">{start}</div>}
        <TabsList ref={list} className="min-w-0 flex-1">
          {panels.map((panel) =>
            icons && panel.icon !== undefined ? (
              <IconTab key={panel.id} panel={panel} icon={panel.icon} />
            ) : (
              <TabsTrigger key={panel.id} value={panel.id} {...{ [PANEL_TAB_ATTRIBUTE]: panel.id }}>
                {panel.title}
              </TabsTrigger>
            ),
          )}
        </TabsList>
        {search !== null ? (
          // The panel's search, from the strip's right end (LF-5).
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="mr-1"
            aria-label={t("panels.search", { panel: active.title })}
            tooltip={t("panels.search", { panel: active.title })}
            onClick={() => search.focus()}
          >
            <SearchIcon />
          </Button>
        ) : null}
        {end === undefined ? null : <div className="mr-1 flex">{end}</div>}
      </div>
      {panels.map((panel) => (
        <TabsContent
          key={panel.id}
          value={panel.id}
          data-panel={panel.id}
          className="overflow-auto"
        >
          <PanelErrorBoundary>
            <panel.component />
          </PanelErrorBoundary>
        </TabsContent>
      ))}
    </Tabs>
  );
}

/**
 * What a collapsed side column leaves (UX-13): a strip with a button for each of its panels, which
 * opens the column at that panel, under the button that opens it at the panel it last showed
 * (#1412).
 */
export function PanelStrip({
  side,
  editorLevel,
  label,
}: {
  readonly side: Side;
  readonly editorLevel: Preferences["editorLevel"];
  readonly label: string;
}) {
  const registry = usePanelRegistry();
  const registered = usePanels();
  const refocusAfter = useContext(RefocusContext);
  const panels = AREAS[side].flatMap((slot) => panelsInSlot(registered, slot, editorLevel));
  return (
    <nav
      aria-label={label}
      {...{ [REGION_ATTRIBUTE]: "" }}
      className="flex h-full flex-col items-center gap-1 bg-panel py-2"
    >
      <AreaButton area={side} action="show" />
      <div aria-hidden className="my-1 h-px w-5 shrink-0 bg-border" />
      {panels.map((panel) => (
        <WithTooltip key={panel.id} tooltip={panel.title}>
          <button
            type="button"
            aria-label={panel.title}
            className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-hover hover:text-foreground focus-visible:focus-ring"
            onClick={() => {
              // The focus goes to the panel's tab as the column opens, not to the page.
              refocusAfter(panelTab(panel.id));
              registry.show(panel.id);
            }}
          >
            {panel.icon === undefined ? (
              <span aria-hidden className="text-xs font-semibold">
                {panel.title.slice(0, 1)}
              </span>
            ) : (
              <panel.icon className="size-4" />
            )}
          </button>
        </WithTooltip>
      ))}
    </nav>
  );
}
