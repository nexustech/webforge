import { t } from "@webforge/i18n";
import { PaintRollerIcon, SquareDashedMousePointerIcon } from "lucide-react";
import {
  type ComponentProps,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useEffectEvent,
  useId,
  useState,
} from "react";
import { cn } from "../../lib/cn.js";
import { ActionField } from "../form/form-fields.js";
import { Button } from "../ui/button.js";
import { EmptyState } from "../ui/empty-state.js";
import { Input } from "../ui/input.js";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../ui/tabs.js";
import { BoxField } from "./box-field.js";
import type { EditPanelField, EditPanelProps, FieldGroup } from "./edit-panel-types.js";
import { useEditorLevel } from "./editor-level.js";
import { FieldRenderersProvider, useFieldRenderers } from "./field-context.js";
import { type CopiedGroup, FieldList, optionGroupKey, optionGroupOf } from "./field-list.js";
import { resettable } from "./field-row.js";
import type { FieldKind, FieldRenderers } from "./field-spec.js";
import { ListField } from "./list-field.js";
import { PLAIN_RENDERERS } from "./plain-renderers.js";

/**
 * The renderers every Edit panel has; the ones the app gives it ({@link FieldRenderersProvider})
 * add kinds or replace these.
 */
const BUILT_IN: FieldRenderers = {
  ...PLAIN_RENDERERS,
  list: ListField,
  box: BoxField,
  // A line that leads elsewhere: a Hero's to the Header's Background (HH-1).
  action: ActionField,
};

/** Whether every Edit panel draws fields of `kind` itself, without the app giving it a renderer. */
export function hasBuiltInRenderer(kind: FieldKind): boolean {
  return BUILT_IN[kind] !== undefined;
}

/** The panel's tabs, starting on `start`, which go to `reveal` as it's asked for (#2942). */
function PanelTabs({
  start,
  reveal,
  ...props
}: Omit<ComponentProps<typeof Tabs>, "value" | "defaultValue" | "onValueChange"> & {
  readonly start: FieldGroup;
  readonly reveal: FieldGroup | undefined;
}) {
  const [tab, setTab] = useState<string>(start);
  useEffect(() => {
    if (reveal !== undefined) setTab(reveal);
  }, [reveal]);
  return <Tabs {...props} value={tab} onValueChange={setTab} />;
}

/**
 * The Edit panel (1.14): the selected element's fields on a Content and a Style tab, each drawn
 * by its kind's renderer. It only shows and reports; the app records each change in the history.
 */
export function EditPanel({
  heading,
  kind,
  headingAside,
  notice,
  fields,
  onChange,
  onChangeOn,
  onCommit,
  device,
  onReset,
  onResetToDefault,
  onPaste,
  groupActions,
  closedGroups,
  onClosedGroupsChange,
  contentOnly = false,
  single = false,
  itemKey,
  reveal,
  styleAction,
  headingHidden = false,
  advancedFooter,
  stickyHeadings = false,
  scrolls = true,
}: EditPanelProps) {
  const idPrefix = useId();
  // The option group copied last (SP-7): kept while other elements are selected, to paste there.
  const [copied, setCopied] = useState<CopiedGroup | null>(null);
  // The search field's text (UX-13): the fields whose name has it are shown. It is the element's:
  // selecting another starts with every field shown.
  const [search, setSearch] = useState({ itemKey, text: "" });
  const query = search.itemKey === itemKey ? search.text : "";
  const setQuery = (text: string) => setSearch({ itemKey, text });
  // The option groups the person closed (UX-13): the app's, else the panel's own.
  const [ownClosed, setOwnClosed] = useState<readonly string[]>([]);
  const closed = closedGroups ?? ownClosed;
  const setClosed = (next: readonly string[]) => {
    if (onClosedGroupsChange === undefined) setOwnClosed(next);
    else onClosedGroupsChange(next);
  };
  const toggle = (key: string) =>
    setClosed(closed.includes(key) ? closed.filter((each) => each !== key) : [...closed, key]);
  const toggleAll = (keys: readonly string[]) =>
    setClosed(
      keys.every((key) => !closed.includes(key))
        ? [...closed, ...keys]
        : closed.filter((key) => !keys.includes(key)),
    );
  // The field asked for, with its tab, and its option group as the closed ones name it (#2942).
  const revealed = fields.find(({ name }) => name === reveal);
  const revealedGroup = revealed && optionGroupKey(revealed.group, optionGroupOf(revealed).id);
  const uncover = useEffectEvent((group: string) => {
    if (query !== "") setQuery("");
    if (closed.includes(group)) toggle(group);
  });
  useEffect(() => {
    if (revealedGroup !== undefined) uncover(revealedGroup);
  }, [revealedGroup]);
  // The app's renderers over the built-in ones, for its fields and its lists' items.
  const renderers: FieldRenderers = { ...BUILT_IN, ...useFieldRenderers() };
  // The Advanced tab and its fields, in Advanced mode (F-ED-11).
  const advanced = useEditorLevel() === "advanced";
  if (heading === undefined) {
    return (
      <EmptyState icon={SquareDashedMousePointerIcon} className="h-full justify-center">
        {t("editPanel.empty")}
      </EmptyState>
    );
  }
  const wanted = query.trim().toLocaleLowerCase();
  const shown = fields.filter(
    (field) =>
      renderers[field.kind] !== undefined &&
      (wanted === "" ||
        field.label.toLocaleLowerCase().includes(wanted) ||
        field.alsoCalled?.includes(wanted) === true),
  );
  const content = shown.filter((field) => field.group === "content");
  const style = shown.filter((field) => field.group === "style");
  /**
   * Whether the item has a Style tab: a field on it, or *Style this ‹kind›…*. Decided on all its
   * fields, so a search that leaves the tab empty doesn't take it away. An item with no style of
   * its own (a List item, styled through its List) has none, as a Content-only item (#1824).
   */
  const styled =
    !contentOnly &&
    (styleAction !== undefined ||
      fields.some((field) => field.group === "style" && renderers[field.kind] !== undefined));
  const advancedFields = shown.filter((field) => field.group === "advanced");
  /**
   * Cmd + Esc in a field resets it to the element's default (F-ED-27, UX-13), on a Mac only:
   * Windows opens the Start menu with Ctrl + Esc (#290).
   */
  const resetFromKeys = (
    event: KeyboardEvent<HTMLElement>,
    groupFields: readonly EditPanelField[],
  ) => {
    if (event.key !== "Escape" || !event.metaKey || onResetToDefault === undefined) {
      return;
    }
    const name = (event.target as Element).closest("[data-field]")?.getAttribute("data-field");
    if (groupFields.some((field) => field.name === name && resettable(field)) && name) {
      event.preventDefault();
      event.stopPropagation();
      onResetToDefault([name]);
    }
  };
  const list = (
    group: FieldGroup,
    groupFields: readonly EditPanelField[],
    top?: ReactNode,
    bottom?: ReactNode,
  ) => (
    <TabsContent
      value={group}
      className={cn(
        scrolls && "overflow-auto",
        // A field the focus moves to scrolls clear of its group's heading, 1.75rem and its line
        // (WCAG 2.4.11, H3).
        scrolls && stickyHeadings && "scroll-pt-8",
      )}
      onKeyDown={(event) => resetFromKeys(event, groupFields)}
    >
      {top}
      <FieldList
        key={itemKey}
        idPrefix={`${idPrefix}${group}`}
        tab={group}
        fields={groupFields}
        onChange={onChange}
        {...(onChangeOn === undefined ? {} : { onChangeOn })}
        onCommit={onCommit}
        device={device}
        query={wanted}
        closed={closed}
        onToggle={toggle}
        onToggleAll={toggleAll}
        copied={copied}
        onCopy={setCopied}
        stickyHeadings={stickyHeadings}
        {...(onResetToDefault === undefined ? {} : { onResetToDefault })}
        {...(onPaste === undefined ? {} : { onPaste })}
        {...(groupActions === undefined ? {} : { groupActions })}
        {...(onReset === undefined ? {} : { onReset })}
      />
      {bottom}
    </TabsContent>
  );
  return (
    <FieldRenderersProvider renderers={renderers}>
      <div className={cn("flex flex-col", scrolls && "h-full")}>
        {headingHidden ? null : (
          <div className="flex items-center gap-1 px-3 pt-2">
            <h2 className="min-w-0 flex-1 truncate text-lg font-semibold text-foreground">
              {heading}
            </h2>
            {headingAside}
          </div>
        )}
        {notice}
        <div className="px-3 pt-2">
          <Input
            type="search"
            aria-label={t("editPanel.search")}
            placeholder={t("editPanel.searchPlaceholder")}
            value={query}
            className="text-xs"
            onChange={(event) => setQuery(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape" && query !== "") {
                event.stopPropagation();
                setQuery("");
              }
            }}
          />
        </div>
        <PanelTabs
          // Keyed by the item's kind: the tab stays while moving between items of one kind, and
          // another kind starts on its first tab with fields. Not by the heading, which a built-in
          // theme's first change renames, losing the place and the focus (#2434). Also by whether
          // there's a Style tab, so one that goes (*Style this…* off for this one of the type) doesn't
          // leave a blank panel.
          key={`${kind}${contentOnly ? ":content" : ""}${styled ? "" : ":unstyled"}`}
          reveal={revealed?.group}
          start={
            contentOnly || single || content.length > 0
              ? "content"
              : style.length > 0
                ? "style"
                : advanced && advancedFields.length > 0
                  ? "advanced"
                  : "content"
          }
          className="min-h-0 flex-1"
        >
          {single ? null : (
            <TabsList aria-label={t("editPanel.tabs")}>
              <TabsTrigger value="content">{t("editPanel.content")}</TabsTrigger>
              {styled ? <TabsTrigger value="style">{t("editPanel.style")}</TabsTrigger> : null}
              {advanced && !contentOnly ? (
                <TabsTrigger value="advanced">{t("editPanel.advanced")}</TabsTrigger>
              ) : null}
            </TabsList>
          )}
          {list("content", content)}
          {!styled || single
            ? null
            : list(
                "style",
                style,
                styleAction === undefined ? undefined : (
                  <div className="px-3 pt-2">
                    <Button
                      variant="outline"
                      size="sm"
                      className="w-full"
                      onClick={styleAction.onSelect}
                    >
                      <PaintRollerIcon aria-hidden />
                      {styleAction.label}
                    </Button>
                  </div>
                ),
              )}
          {advanced && !contentOnly && !single
            ? list("advanced", advancedFields, undefined, advancedFooter)
            : null}
        </PanelTabs>
      </div>
    </FieldRenderersProvider>
  );
}
