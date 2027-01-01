import { type DisabledReasonText, reason, t } from "@webforge/i18n";
import { sameJson } from "@webforge/model";
import { type ComponentDef, isTextSwitch } from "@webforge/site-components";
import { disposers } from "../editor/disposers.js";
import type { EditorSession } from "../editor/editor-session.js";
import { fieldGroupOf } from "../editor/field-group.js";
import { type FieldTarget, fieldTarget, nearestHolder } from "../editor/field-target.js";
import { pastedStyleLabel } from "../editor/labels.js";
import { COMMAND_IDS } from "../shell/command-ids.js";
import { availability, type CommandRegistry, untilFirstUpdate } from "../shell/commands.js";
import { copiedValues, usableFields } from "./usable-fields.js";

/** What Copy Style keeps (1.37, UX-14): the element's type, and the values of its style fields. */
export type CopiedStyle = {
  readonly type: string;
  /** The component's display name, for the Paste Style label on other types. */
  readonly label: string;
  readonly values: Readonly<Record<string, unknown>>;
};

/** What the style clipboard needs of the editor session. */
export type StyleSession = Pick<EditorSession, "history" | "ui" | "library" | "edit">;

/**
 * The fields Copy Style copies: those on the Edit panel's Style tab (sizes, colours, spacing,
 * widths), never content, lists or slots, nor rich text a site's own component puts there (#2853),
 * nor the switch for a section's text (#2966), which says whether its words show: pasted, it would
 * hide one section's, or show another's starter sentence.
 */
export function styleFieldsOf(component: ComponentDef): string[] {
  return Object.entries(component.fields)
    .filter(
      ([name, field]) =>
        fieldGroupOf(field) === "style" &&
        !isTextSwitch(name, field) &&
        field.kind !== "list" &&
        field.kind !== "slot" &&
        field.kind !== "richtext",
    )
    .map(([name]) => name);
}

/** The last target found, by the document, page and selection it was found in. */
const lastTargets = new WeakMap<
  StyleSession,
  {
    readonly site: unknown;
    readonly pageId: unknown;
    readonly nodeId: unknown;
    readonly target: FieldTarget | undefined;
  }
>();

/**
 * The selected element, as the Edit panel changes it, if one is selected. Found again only when the
 * document, the page or the selection has changed, not on every check of the commands' state.
 */
function selectedTarget(session: StyleSession): FieldTarget | undefined {
  const site = session.history.document.getState();
  const { pageId, nodeId } = session.ui.getState();
  const last = lastTargets.get(session);
  if (last?.site === site && last.pageId === pageId && last.nodeId === nodeId) return last.target;
  const target = fieldTarget(site, session.library, pageId, nodeId);
  lastTargets.set(session, { site, pageId, nodeId, target });
  return target;
}

/** The selected element's style, or undefined if nothing with a style is selected. */
export function copyStyle(session: StyleSession): CopiedStyle | undefined {
  const target = selectedTarget(session);
  if (target === undefined) return undefined;
  const names = styleFieldsOf(target.component);
  if (names.length === 0) return undefined;
  return {
    type: target.node.type,
    label: target.component.label,
    values: copiedValues(
      target.component,
      session.history.document.getState().theme.looks,
      target.node,
      Object.fromEntries(
        names.map((name) => [
          name,
          structuredClone(target.storedOr(name, target.node.props[name])),
        ]),
      ),
    ),
  };
}

/** Whether `copied` can be pasted onto the selected element: one of the same type. */
export function canPasteStyle(session: StyleSession, copied: CopiedStyle | undefined): boolean {
  return copied !== undefined && selectedTarget(session)?.node.type === copied.type;
}

/**
 * Gives the selected element `copied`'s style, as one undo step "Pasted style on Heading" (D2), or
 * named as any change in a linked copy is. A field it can't use, with the style it is given, is left
 * as it is, as is a choice that would change nothing seen (a List's numbers while it has an icon). Nothing is recorded when
 * its style is the same already. Returns whether it changed.
 */
export function pasteStyle(session: StyleSession, copied: CopiedStyle): boolean {
  const target = selectedTarget(session);
  if (target === undefined || target.node.type !== copied.type) return false;
  const { looks } = session.history.document.getState().theme;
  const usable = usableFields(target.component, looks, target.node, copied.values);
  const changed = Object.entries(copied.values).filter(
    ([name, value]) =>
      usable(name) && !sameJson(target.storedOr(name, target.node.props[name]), value),
  );
  if (changed.length === 0) return false;
  const label = target.copyLabel ?? pastedStyleLabel(target.editOf("props", ""), session.library);
  session.edit("props", label, (draft) => {
    for (const [name, value] of changed) target.write(draft, name, () => structuredClone(value));
  });
  return true;
}

/**
 * Why Copy Style can't copy the selected element's style, while it can't (#1815): Content mode
 * has no Style tab (M3); a child item (a List item, an FAQ's Question) has no style of its own,
 * but the item holding it does. No reason with nothing selected, as for Rename.
 */
function copyStyleRefusal(
  session: StyleSession,
  target: FieldTarget | undefined,
  locked: boolean,
): DisabledReasonText | undefined {
  if (session.ui.getState().nodeId === null || target === undefined) {
    return reason("shell.disabled.noSelection");
  }
  // Copying changes nothing: it's off because Content mode has no Style tab.
  if (locked) return reason("edit.copyStyle.contentMode");
  if (styleFieldsOf(target.component).length > 0) return undefined;
  // A child item without a style of its own: its holder's, if it has one.
  const holder =
    target.component.place === "child"
      ? nearestHolder(session.library, target, (component) => styleFieldsOf(component).length > 0)
      : undefined;
  return holder === undefined
    ? reason("edit.copyStyle.none")
    : reason("edit.copyStyle.inParent", { parent: holder.label });
}

/**
 * Registers Copy Style and Paste Style (1.37, UX-14) in the Edit menu and the command box, with
 * Ctrl/Cmd+Alt+C and Ctrl/Cmd+Alt+V. The copied style is the editor's own, not the system
 * clipboard's or the document's. Paste Style is offered only for an element of the type copied
 * (its label then says which). Both are off in Content mode (M3), which has no Style tab. Returns a function that removes
 * them, and one that follows Content mode's lock.
 */
export function registerStyleCommands(
  registry: CommandRegistry,
  session: StyleSession,
  beforeAction: () => void,
): { readonly remove: () => void; readonly setLayoutLocked: (locked: boolean) => void } {
  let copied: CopiedStyle | undefined;
  let locked = false;
  const update = () => {
    const target = selectedTarget(session);
    // Content mode has no Style tab, and nothing to paste a style into.
    registry.update(COMMAND_IDS.copyStyle, availability(copyStyleRefusal(session, target, locked)));
    registry.update(COMMAND_IDS.pasteStyle, {
      ...availability(
        locked
          ? reason("shell.disabled.layoutLocked")
          : copied === undefined
            ? reason("edit.pasteStyle.nothingCopied")
            : canPasteStyle(session, copied)
              ? undefined
              : reason("edit.pasteStyle.selectKind", { item: copied.label }),
      ),
      label:
        copied === undefined || target?.node.type === copied.type
          ? t("edit.pasteStyle")
          : t("edit.pasteStyleOnto", { item: copied.label }),
    });
  };
  const removers = disposers(
    registry.register({
      id: COMMAND_IDS.copyStyle,
      label: t("edit.copyStyle"),
      menu: "edit",
      ...untilFirstUpdate(),
      run: () => {
        if (locked) return;
        beforeAction();
        copied = copyStyle(session) ?? copied;
        update();
      },
    }),
    registry.register({
      id: COMMAND_IDS.pasteStyle,
      label: t("edit.pasteStyle"),
      menu: "edit",
      ...availability(reason("edit.pasteStyle.nothingCopied")),
      run: () => {
        if (locked || copied === undefined) return;
        beforeAction();
        pasteStyle(session, copied);
      },
    }),
    session.ui.subscribe(update),
    session.history.document.subscribe(update),
  );
  update();
  return {
    remove: () => {
      removers.dispose();
    },
    setLayoutLocked: (next) => {
      locked = next;
      update();
    },
  };
}
