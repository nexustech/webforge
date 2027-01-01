import {
  Button,
  cn,
  DropdownMenuItem,
  DropdownMenuSeparator,
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
  Input,
  LiveEmptyState,
  type MenuDialogHandlers,
  PointMenu,
  RowActions,
  type RowMenu,
  ScrollArea,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  useMenuDialog,
  useRowMenus,
} from "@webforge/editor-ui";
import { type DisabledReasonText, reason, t } from "@webforge/i18n";
import type { ComponentId, SharedSectionId } from "@webforge/model";
import { LucideIcon } from "@webforge/site-components";
import { ChevronRightIcon, FileInputIcon, Link2Icon, SearchIcon } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import type { AddItem } from "../editor/add-item.js";
import { type AddTab, addRefusal, groupItems } from "./add-items.js";

/** What the "…" menu of a shared section offers (1.29): each opens a dialog. */
export type SharedSectionActions = {
  /** Asks for a new name for shared section `id`. */
  readonly rename: (id: SharedSectionId) => void;
  /** Deletes shared section `id`, asking first when pages have copies of it (D7). */
  readonly remove: (id: SharedSectionId) => void;
};

/** What the panel offers for the site's own components (C7, #2165). */
export type OwnComponentActions = {
  /** *Add from a File…*: asks for a file to add one from. */
  readonly addFromFile: () => void;
  /** Asks whether to keep the code of the component `id`, or reviews an AI's (#2170). */
  readonly keepCode: (id: ComponentId) => void;
  /** Deletes the component `id` and its uses, asking first when pages have any (D7). */
  readonly remove: (id: ComponentId) => void;
};

/** The person's favourites (1.34): which items are, and switching one on or off. */
type AddFavourites = {
  readonly has: (type: string) => boolean;
  readonly toggle: (type: string) => void;
};

/** Props of {@link AddPanel}. */
export type AddPanelProps = {
  readonly sections: readonly AddItem[];
  readonly elements: readonly AddItem[];
  readonly tab: AddTab;
  readonly onTabChange: (tab: AddTab) => void;
  /** Adds a component of `type` to the page, where a click adds it. */
  readonly onAdd: (type: string) => void;
  /** Whether a click on `type` has somewhere to add it. */
  readonly canAdd: (type: string) => boolean;
  /** What the Elements tab says when no element can be added, and why (#1012). */
  readonly noElementsHint?: string;
  /**
   * The same in a reason's form, for each element's button while none can be added (#2187): off
   * with a reason, as every button is. No sections yet when left out, as the hint's default says.
   */
  readonly noElementReason?: DisabledReasonText;
  /**
   * Set while the canvas's + waits for a section to add at its place: after the named section, or
   * at the top of the page (`null`).
   */
  readonly point: { readonly after: string | null } | null;
  readonly onCancelPoint: () => void;
  /**
   * Makes an item's element drag a new `type` onto the canvas, until the returned call (the canvas
   * engine's `addDragSource`); left out while there is no canvas.
   */
  readonly dragSource?: ((element: HTMLElement, type: string) => () => void) | undefined;
  /** Rename and Delete for the shared sections listed (1.29); no menu when left out. */
  readonly sharedActions?: SharedSectionActions | undefined;
  /** *Add from a File…*, and Delete for the site's own components listed (#2165); none left out. */
  readonly ownActions?: OwnComponentActions | undefined;
  /** The site's own components whose code isn't trusted on this computer: their rows say so. */
  readonly notKept?: ReadonlySet<ComponentId> | undefined;
  /** The item to bring into view, whatever search or closed group hides it: a new object each time. */
  readonly reveal?: { readonly type: string } | null;
  /** It has been, so the panel opened again later doesn't go back to it. */
  readonly onRevealed?: () => void;
  /** Add to Favourites and Remove from Favourites on each item (1.34); no menu when left out. */
  readonly favourites?: AddFavourites | undefined;
  /** A larger preview of an item, shown on hover or focus (UX-10); none when it gives none. */
  readonly preview?: ((item: AddItem) => ReactNode) | undefined;
};

/**
 * One component to add: a click (or Enter) adds it, and it can be dragged onto the canvas. A shared
 * section is added by a click, as a linked copy.
 */
function AddButton({
  item,
  why,
  onAdd,
  dragSource,
  withMenu,
  favourites,
  favouriteMenu,
  preview,
  note,
}: {
  readonly item: AddItem;
  /** What's said under its name: that its code hasn't been kept (#2165). */
  readonly note: string | undefined;
  /**
   * Why it can't be added, while it can't (#1677, #2187): it's then unavailable, keeping the
   * focus, and its tooltip says why.
   */
  readonly why: DisabledReasonText | undefined;
  readonly onAdd: (type: string) => void;
  readonly dragSource: AddPanelProps["dragSource"];
  /** Leaves room for the item's "…" menu. */
  readonly withMenu: boolean;
  readonly favourites: AddPanelProps["favourites"];
  /** Its right-click menu, from the list's `useRowMenus`: one open at a time across the panel. */
  readonly favouriteMenu: RowMenu;
  readonly preview: AddPanelProps["preview"];
}) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const element = ref.current;
    // A shared section and a preset are placed by a click only: the canvas drags in components.
    if (
      element === null ||
      dragSource === undefined ||
      why !== undefined ||
      item.sharedSectionId !== undefined ||
      item.preset === true
    ) {
      return;
    }
    return dragSource(element, item.type);
  }, [dragSource, item.type, item.sharedSectionId, item.preset, why]);
  const own = item.ownComponent !== undefined;
  // One of the site's own has none: drawing it for a card would run its code as the pointer passes.
  const card = own ? undefined : preview?.(item);
  const hasCard = card !== undefined && card !== null;
  // The preview card opens on hover from the pointer's own events: the canvas's drag handle
  // covers the button, and React doesn't report entering a button through it (the handle is
  // Puck's). Focus opens it as usual; pressing (to add or drag) closes it.
  const [cardOpen, setCardOpen] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (element === null || !hasCard) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const later = (open: boolean, delay: number) => (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      clearTimeout(timer);
      timer = setTimeout(() => setCardOpen(open), delay);
    };
    const listeners = [
      ["pointerenter", later(true, HOVER_CARD_OPEN_DELAY)],
      ["pointerleave", later(false, HOVER_CARD_CLOSE_DELAY)],
      ["pointerdown", later(false, 0)],
    ] as const;
    for (const [type, listener] of listeners) element.addEventListener(type, listener);
    return () => {
      clearTimeout(timer);
      for (const [type, listener] of listeners) element.removeEventListener(type, listener);
    };
  }, [hasCard]);
  // The triggers nest around the button itself: a menu or card's root renders nothing to pass
  // a trigger's handlers to.
  // A suggested item is offered only under Suggested, so it can't be a favourite.
  const canFavour = favourites !== undefined && item.suggested !== true;
  // Right-click, or the keyboard's context-menu key (Shift+F10) on the focused item.
  let trigger: ReactNode = (
    // A plain row (LF-6): no outline, its own icon (#1753), the hover colour of a list.
    <Button
      ref={ref}
      type="button"
      size="sm"
      variant="ghost"
      // The row's width: its hover, its click and the canvas's drag handle reach across the row.
      // Relative: the drag handle covers the button.
      className={cn(
        "relative h-7 w-full justify-start px-1.5 font-normal",
        withMenu && "pr-8",
        // Its name is whatever its file gives, up to 100 characters: it wraps.
        own && "h-auto min-h-7 py-1 text-left whitespace-normal",
      )}
      unavailable={why ?? false}
      onClick={() => onAdd(item.type)}
      onContextMenu={canFavour ? favouriteMenu.onContextMenu : undefined}
    >
      <LucideIcon name={item.icon} className="size-4 text-muted-foreground" />
      {item.sharedSectionId !== undefined && (
        // Shared, as Layers marks its copies (#1753); the group's heading says it in words.
        <Link2Icon aria-hidden className="text-muted-foreground" />
      )}
      {own ? (
        <span className="min-w-0 [overflow-wrap:anywhere]">
          {item.label}
          {note === undefined ? null : (
            <span className="block text-xs text-muted-foreground">{note}</span>
          )}
        </span>
      ) : (
        item.label
      )}
    </Button>
  );
  if (hasCard) {
    trigger = (
      <HoverCard
        open={cardOpen}
        onOpenChange={setCardOpen}
        openDelay={HOVER_CARD_OPEN_DELAY}
        closeDelay={HOVER_CARD_CLOSE_DELAY}
      >
        <HoverCardTrigger asChild>{trigger}</HoverCardTrigger>
        <HoverCardContent>{card}</HoverCardContent>
      </HoverCard>
    );
  }
  // One of the site's own has its right-click menu from its "…" button's.
  if (favourites === undefined || !canFavour || own) return trigger;
  return (
    <>
      {trigger}
      <PointMenu
        menu={favouriteMenu}
        label={item.label}
        items={() => <FavouriteItem type={item.type} favourites={favourites} />}
      />
    </>
  );
}

/** Add to Favourites, or Remove from Favourites, in an item's menu. */
function FavouriteItem({
  type,
  favourites,
}: {
  readonly type: string;
  readonly favourites: NonNullable<AddPanelProps["favourites"]>;
}) {
  return (
    <DropdownMenuItem onSelect={() => favourites.toggle(type)}>
      {t(favourites.has(type) ? "add.favourite.remove" : "add.favourite.add")}
    </DropdownMenuItem>
  );
}

/** How long the pointer rests on an item before its preview shows, and leaves before it goes. */
const HOVER_CARD_OPEN_DELAY = 400;
const HOVER_CARD_CLOSE_DELAY = 100;

/**
 * The "…" menu of a shared section in the list (1.29): Rename… and Delete…, each opening its dialog
 * once the menu has closed. Its button is always shown, quietly, as a page's is (#1446); the card's
 * own right-click keeps its favourites.
 */
function SharedSectionMenu({
  item,
  onRename,
  onDelete,
  menuDialog,
}: {
  readonly item: AddItem;
  readonly onRename: () => void;
  readonly onDelete: () => void;
  readonly menuDialog: MenuDialogHandlers;
}) {
  return (
    <RowActions
      label={t("add.sharedActions", { name: item.label })}
      menuDialog={menuDialog}
      className="absolute top-0.5 right-0.5"
      items={() => (
        <>
          <DropdownMenuItem onSelect={onRename}>{t("add.sharedRename")}</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={onDelete}>
            {t("add.sharedDelete")}
          </DropdownMenuItem>
        </>
      )}
    />
  );
}

/** The "…" menu of one of the site's own components, and its right-click's (C7, #2165). */
function OwnComponentMenu({
  item,
  menu,
  favourites,
  onKeepCode,
  onDelete,
  menuDialog,
}: {
  readonly item: AddItem;
  readonly menu: RowMenu;
  readonly favourites: AddPanelProps["favourites"];
  /** Given while its code isn't kept, which its row says: the one way to keep it with no use yet. */
  readonly onKeepCode: (() => void) | undefined;
  readonly onDelete: () => void;
  readonly menuDialog: MenuDialogHandlers;
}) {
  return (
    <RowActions
      label={t("add.sharedActions", { name: item.label })}
      menu={menu}
      menuDialog={menuDialog}
      className="absolute top-0.5 right-0.5"
      items={() => (
        <>
          {favourites === undefined ? null : (
            <>
              <FavouriteItem type={item.type} favourites={favourites} />
              <DropdownMenuSeparator />
            </>
          )}
          {onKeepCode === undefined ? null : (
            <DropdownMenuItem onSelect={onKeepCode}>
              {t("componentImport.keep.command")}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onSelect={onDelete}>{t("add.sharedDelete")}</DropdownMenuItem>
        </>
      )}
    />
  );
}

/** What a tab's group is closed by. */
const groupKey = (kind: "section" | "element", category: string) => `${kind}:${category}`;

/**
 * The Add panel (F-ED-1, UI1): Sections | Elements, a search box, and each tab's components in
 * categories. A click (or Enter) adds one where it fits: a section after the selected one, or where
 * the canvas's + was clicked; an element into the selected section. Or drag one onto the canvas,
 * where its drop indicators show where it may go. The site's shared sections come first under
 * Sections, each placed as a linked copy (F-ED-23), with a "…" menu to rename or delete it.
 * The site's own components are in a group of their own in both tabs, and each tab ends with *Add
 * from a File…* (C7, #2165). Header, Footer and child-only components are never offered (ADR 0005). Hidden in Content mode.
 */
export function AddPanel({
  sections,
  elements,
  tab,
  onTabChange,
  onAdd,
  canAdd,
  noElementsHint = t("add.noSection"),
  noElementReason = reason("add.reason.noSection"),
  point,
  onCancelPoint,
  dragSource,
  sharedActions,
  ownActions,
  notKept,
  reveal = null,
  onRevealed,
  favourites,
  preview,
}: AddPanelProps) {
  const [query, setQuery] = useState("");
  // The categories the person closed, by tab and name (LF-6); a search shows them all open.
  const [closed, setClosed] = useState<ReadonlySet<string>>(() => new Set());
  const searching = query.trim() !== "";
  // A shared section's dialog opens once its menu has closed, so focus stays in the dialog.
  // The items' right-click menus, one open at a time.
  const itemMenus = useRowMenus();
  const menuDialog = useMenuDialog(
    (next: { readonly kind: keyof SharedSectionActions; readonly id: SharedSectionId }) =>
      sharedActions?.[next.kind](next.id),
  );

  const ownMenuDialog = useMenuDialog(
    ({ kind, id }: { readonly kind: "keepCode" | "remove"; readonly id: ComponentId }) =>
      ownActions?.[kind](id),
  );
  // The row asked for, brought into view once nothing hides it: its own group's, not Favourites'.
  const revealed = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (reveal === null) return undefined;
    setQuery("");
    // Its own group alone: the others stay as the person left them.
    const shown = (["section", "element"] as const).flatMap((kind) =>
      (kind === "section" ? sections : elements)
        .filter((item) => item.type === reveal.type && !item.repeat)
        .map((item) => groupKey(kind, item.category)),
    );
    setClosed((current) => new Set([...current].filter((key) => !shown.includes(key))));
    // Drawn by then, on its tab, with its group open.
    const frame = requestAnimationFrame(() => {
      revealed.current?.scrollIntoView({ block: "nearest" });
      onRevealed?.();
    });
    return () => cancelAnimationFrame(frame);
  }, [reveal, onRevealed, sections, elements]);

  const list = (items: readonly AddItem[], kind: "section" | "element", hint: string) => {
    const groups = groupItems(items, query);
    // With some to add, each that can't doesn't fit what's selected (#1677). With none, each
    // says why none can, as the hint does (#2187).
    const someAddable = items.some((item) => canAdd(item.type));
    const notHere = addRefusal(kind === "element", someAddable, () => noElementReason);
    return (
      <ScrollArea className="min-h-0 flex-1">
        <p className="m-0 px-2 pb-1 text-2xs text-muted-foreground">{hint}</p>
        <LiveEmptyState empty={groups.length === 0}>
          {t("add.noMatch", { query: query.trim() })}
        </LiveEmptyState>
        {groups.map((group) => {
          const name = group.category || t("add.other");
          const key = groupKey(kind, group.category);
          return (
            // A category the person can close (LF-6), with its triangle; a search opens all.
            <details
              key={group.category}
              open={searching || !closed.has(key)}
              className="group/category px-2 pb-1"
            >
              <summary
                // The panel keeps which are open, not the page: a click toggles that, and the
                // <details> follows. A search shows every category, so a click there does
                // nothing (#421 review). On the way down, so the toggle is cancelled before
                // anything on the way up could act on it.
                onClickCapture={(event) => {
                  event.preventDefault();
                  if (searching) return;
                  setClosed((current) => {
                    const next = new Set(current);
                    if (!next.delete(key)) next.add(key);
                    return next;
                  });
                }}
                className="flex cursor-default list-none items-center gap-1 rounded-sm py-1 text-xs font-semibold outline-none focus-visible:focus-ring [&::-webkit-details-marker]:hidden"
              >
                <ChevronRightIcon
                  aria-hidden
                  className="size-3 shrink-0 transition-transform group-open/category:rotate-90"
                />
                {name}
              </summary>
              <ul aria-label={name} className="m-0 grid list-none gap-px p-0 pb-1">
                {group.items.map((item) => {
                  const shared = sharedActions === undefined ? undefined : item.sharedSectionId;
                  const own = ownActions === undefined ? undefined : item.ownComponent;
                  // By its group too: Favourites lists an item its category lists as well.
                  const menu = itemMenus.of(`${key}:${item.type}`);
                  return (
                    <li
                      key={item.type}
                      ref={item.type === reveal?.type && !item.repeat ? revealed : undefined}
                      // Brought into view with its group's heading above it.
                      className="group relative scroll-mt-8"
                    >
                      <AddButton
                        item={item}
                        why={canAdd(item.type) ? undefined : notHere}
                        onAdd={onAdd}
                        dragSource={dragSource}
                        withMenu={shared !== undefined || own !== undefined}
                        favourites={favourites}
                        favouriteMenu={menu}
                        preview={preview}
                        note={
                          item.ownComponent !== undefined && notKept?.has(item.ownComponent)
                            ? t("add.codeNotKept")
                            : undefined
                        }
                      />
                      {own !== undefined && (
                        <OwnComponentMenu
                          item={item}
                          menu={menu}
                          favourites={favourites}
                          onKeepCode={
                            notKept?.has(own)
                              ? () => ownMenuDialog.choose({ kind: "keepCode", id: own })
                              : undefined
                          }
                          onDelete={() => ownMenuDialog.choose({ kind: "remove", id: own })}
                          menuDialog={ownMenuDialog}
                        />
                      )}
                      {shared !== undefined && (
                        <SharedSectionMenu
                          item={item}
                          onRename={() => menuDialog.choose({ kind: "rename", id: shared })}
                          onDelete={() => menuDialog.choose({ kind: "remove", id: shared })}
                          menuDialog={menuDialog}
                        />
                      )}
                    </li>
                  );
                })}
              </ul>
            </details>
          );
        })}
        {ownActions === undefined ? null : (
          <div className="px-2 pb-2">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-7 w-full justify-start px-1.5 font-normal"
              tooltip={t("componentImport.tooltip")}
              onClick={ownActions.addFromFile}
            >
              <FileInputIcon aria-hidden className="size-4 text-muted-foreground" />
              {t("componentImport.command")}
            </Button>
          </div>
        )}
      </ScrollArea>
    );
  };

  const elementsHint = elements.some((item) => canAdd(item.type))
    ? t("add.elementsHint")
    : noElementsHint;

  return (
    <Tabs
      value={tab}
      onValueChange={(value) => onTabChange(value === "elements" ? "elements" : "sections")}
      className="h-full min-h-0"
    >
      <TabsList aria-label={t("add.kinds")}>
        <TabsTrigger value="sections">{t("add.sections")}</TabsTrigger>
        <TabsTrigger value="elements">{t("add.elements")}</TabsTrigger>
      </TabsList>
      <div className="relative px-2 py-1.5">
        <SearchIcon
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-3.5 size-3.5 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          type="search"
          aria-label={t("add.search")}
          placeholder={t("add.searchPlaceholder")}
          className="pl-7"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      <TabsContent value="sections" className="flex flex-col">
        {point !== null && (
          <div role="status" className="mx-2 mb-2 flex items-center gap-2 rounded-sm bg-tabs p-2">
            <p className="m-0 flex-1 text-xs">
              {point.after === null
                ? t("add.point.start")
                : t("add.point.after", { item: point.after })}
            </p>
            <Button type="button" size="sm" variant="ghost" onClick={onCancelPoint}>
              {t("add.point.cancel")}
            </Button>
          </div>
        )}
        {list(sections, "section", t("add.sectionsHint"))}
      </TabsContent>
      <TabsContent value="elements" className="flex flex-col">
        {list(elements, "element", elementsHint)}
      </TabsContent>
    </Tabs>
  );
}
