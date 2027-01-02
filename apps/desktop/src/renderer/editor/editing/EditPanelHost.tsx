import { EditPanel, EmptyState, type GroupAction, useEditorLevel } from "@webforge/editor-ui";
import { plural, t } from "@webforge/i18n";
import { type ComponentId, pageAnchors } from "@webforge/model";
import { menuLinksToSections as linksToSections } from "@webforge/site-components";
import { SquareDashedIcon } from "lucide-react";
import { type ReactNode, useEffect, useMemo } from "react";
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import type { EditorSession } from "../editor-session.js";
import { breakpointOf, DEVICES } from "../responsive-value.js";
import { shownLayout } from "../shared-layout.js";
import { useComponents, useDocument, useUi } from "../use-document.js";
import type { ItemRequests } from "../window-services.js";
import { type CodeAbout, type CodePlace, followCode } from "./code-edit.js";
import { createEditPanelController } from "./edit-panel-controller.js";
import {
  anchorProblem,
  type DialogGroups,
  fieldsFor,
  panelSlice,
  sameSlice,
} from "./edit-panel-fields.js";
import { headerBackgroundField, headerBackgroundLine, sameLine } from "./header-background-line.js";
import { ItemCss } from "./ItemCss.js";
import type { ItemCssServices } from "./ItemCssView.js";

/** Props of {@link EditPanelHost}. */
export type EditPanelHostProps = {
  readonly session: EditorSession;
  /** Ends a canvas text session before the panel changes the document. */
  readonly flush: () => void;
  /** Shows the Content tab only: Content mode locks styles and the Advanced settings (M3). */
  readonly contentOnly?: boolean;
  /**
   * The option groups the person closed, by component type (UX-13), and how to change them: UI
   * state, kept in the preferences, never in the document.
   */
  readonly closedGroups?: Readonly<Record<string, readonly string[]>>;
  readonly onClosedGroupsChange?: (type: string, closed: readonly string[]) => void;
  /** The app's actions in an option group's right-click menu: Apply Look to Every… (2.27). */
  readonly groupActions?: (id: string) => readonly GroupAction[];
  /**
   * Shows where an Appearance field's value comes from (CT-3): a Theme tab field, or a kind's look
   * (`look:‹type›`). Without it, the words say so but show nothing.
   */
  readonly revealSource?: (target: string) => void;
  /**
   * Only the Appearance group's fields, as one list without tabs or a heading: *Style this
   * Feature…*'s (3.13a), which names the element itself.
   */
  readonly appearanceOnly?: boolean;
  /**
   * With {@link appearanceOnly}, how *Style this ‹component›…* arranges the fields (3.13b): its
   * groups in order, and each field's group, or none to leave it out. The deeper groups' fields,
   * which the Style tab leaves out, show then. Without it, the Appearance group alone.
   */
  readonly dialogGroups?: DialogGroups | undefined;
  /** The Style tab's *Style this Feature…* button (3.13a); none without it. */
  readonly styleAction?: { readonly label: string; readonly onSelect: () => void } | undefined;
  /** Beside the selected element's name: the Edit panel's **?** (5.4b). */
  readonly headingAside?: ReactNode;
  /** Under it, for one of the site's own components, by its id: *Keep the Code…* (#2165). */
  readonly notice?: (id: ComponentId) => ReactNode;
  /** The Advanced tab's read-only *CSS* of the item (3.14); none without it. */
  readonly itemCss?: ItemCssServices | undefined;
  /** Opens an element's code in a larger editor (#1223); no button without it. */
  readonly onOpenCode?: ((place: CodePlace, about: CodeAbout) => void) | undefined;
  /** Each group's heading kept in view while its fields are: a panel in a dialog (H3). */
  readonly stickyHeadings?: boolean | undefined;
  /**
   * The item whose row is asked for (#2942): its list is brought into view, whichever tab, closed
   * group or search hides it, so the list can open the row. None in a dialog.
   */
  readonly itemToShow?: ItemRequests | undefined;
};

/** What asks for no item. */
const NO_ITEM: ItemRequests = createStore(() => ({}));

/**
 * The Edit panel for the element selected on the canvas (1.14): the fields `fieldsFor` draws for
 * it, and their changes, which `createEditPanelController` makes into history steps.
 */
export function EditPanelHost({
  session,
  flush,
  contentOnly = false,
  closedGroups,
  onClosedGroupsChange,
  groupActions,
  revealSource,
  appearanceOnly = false,
  dialogGroups,
  styleAction,
  headingAside,
  notice,
  itemCss,
  onOpenCode,
  stickyHeadings = false,
  itemToShow = NO_ITEM,
}: EditPanelHostProps) {
  const asked = useStore(itemToShow, ({ item }) => item);
  // Drawn again when the site's list of components is another (#2158).
  const library = useComponents(session);
  // The Advanced tab: classes, attributes and the anchor (Advanced mode, F-ED-11).
  const advanced = useEditorLevel() === "advanced";
  const { pageId, nodeId, viewport, others = [] } = useUi(session, (ui) => ui);
  const { target, cantShow } = useDocument(
    session,
    (site) => panelSlice(site, library, { pageId, nodeId }),
    (a, b) => sameSlice(a, b, library),
  );
  // The theme the section's overlay warning checks its text against (2.26).
  const theme = useDocument(session, (site) => site.theme);
  // Whether the Header offers *Highlight the section in view* (5.10b).
  const menuLinksToSections = useDocument(session, (site) => linksToSections(site.menu));
  // Whether the Header offers its logo's place and size (HF-1).
  const hasLogo = useDocument(session, (site) => site.settings.general.logo !== undefined);
  // A Hero that opens its page leads to the Header's Background (HH-1).
  const headerLine = useDocument(
    session,
    (site) => headerBackgroundLine(site, pageId, nodeId, library),
    sameLine,
  );
  const breakpoint = breakpointOf(viewport);

  const controller = useMemo(() => createEditPanelController(session), [session]);
  // The latest `flush`, before anyone can type: the host's owner may make it anew on every drawing.
  useEffect(() => controller.setFlush(flush));
  // A run ends when the selection or the device view moves on while its field keeps focus (undo,
  // the canvas); closing the panel mid-drag cancels the drag (U2).
  const selectedId = target?.id;
  useEffect(() => controller.follow(selectedId, breakpoint), [controller, selectedId, breakpoint]);
  useEffect(() => () => controller.dispose(), [controller]);

  if (others.length > 0) {
    // Several selected elements (1.31): editing their fields together comes later.
    return (
      <p
        role="status"
        className="flex h-full items-center justify-center p-4 text-center text-xs text-muted-foreground"
      >
        {plural("editPanel.several", others.length + 1)}
      </p>
    );
  }
  // An element of a component the site's list lacks: nothing to edit, and the panel says why (#2158).
  if (cantShow) {
    // The panel's own empty state, as with nothing selected (§8.1 of the UI rules).
    return (
      <EmptyState icon={SquareDashedIcon} className="h-full justify-center">
        {t("editPanel.cantShow")}
      </EmptyState>
    );
  }
  if (target === undefined) {
    return (
      <EditPanel kind="none" fields={[]} onChange={() => undefined} onCommit={() => undefined} />
    );
  }
  const { node, component, id } = target;
  // A code field belongs to the element it was drawn for, whatever is selected by the time it says
  // what was typed, or hears of a change (#1223).
  const placeOf = (name: string): CodePlace => ({ pageId, nodeId: id, name });
  // An element on this page alone links to its sections; the Header's and a shared one's show on
  // other pages too, so theirs are all of the site's.
  const anchors =
    target.region === undefined && target.design === undefined && target.inCopy === undefined
      ? () => {
          const site = session.history.document.getState();
          const content = site.pages[pageId]?.doc.content ?? [];
          const found = pageAnchors(content, site.sharedSections, shownLayout(site, pageId));
          return [...found].sort();
        }
      : undefined;
  const own = fieldsFor(target, {
    library,
    theme,
    breakpoint,
    site: { menuLinksToSections, hasLogo },
    advanced,
    anchorProblem: (anchor) =>
      anchorProblem(session.history.document.getState(), target.kept, pageId, anchor),
    appearanceOnly,
    dialogGroups,
    openStyle: styleAction?.onSelect,
    revealSource,
    code: (name) => ({
      anchors,
      follow: (show) => followCode(session, placeOf(name), show),
      openLarger:
        onOpenCode === undefined
          ? undefined
          : () =>
              onOpenCode(placeOf(name), {
                item: component.label,
                field: component.fields[name]?.label ?? "",
                anchors,
              }),
    }),
  });
  // First on the Style tab, where the section's look is (HH-1).
  const fields =
    headerLine === undefined || appearanceOnly
      ? own
      : [headerBackgroundField(headerLine, (header) => session.select(header)), ...own];

  return (
    <EditPanel
      heading={component.label}
      kind={node.type}
      headingAside={headingAside}
      notice={component.stored === undefined ? undefined : notice?.(component.stored.id)}
      headingHidden={appearanceOnly}
      fields={fields}
      device={t(`device.${breakpoint}`)}
      onChange={(name, value) => {
        if (component.fields[name]?.kind === "code" && typeof value === "string") {
          controller.writeCode(placeOf(name), value);
        } else controller.change(name, value);
      }}
      onChangeOn={(name, device, value) => {
        const at = DEVICES.find((each) => each === device);
        if (at !== undefined) controller.change(name, value, at);
      }}
      onCommit={(name) => controller.commit(name)}
      onReset={(name) => controller.reset(name)}
      onResetToDefault={(names, group) => controller.resetToDefault(names, group)}
      onPaste={(values, group) => controller.paste(values, group)}
      {...(groupActions === undefined ? {} : { groupActions })}
      {...(closedGroups === undefined
        ? {}
        : {
            closedGroups: closedGroups[node.type] ?? [],
            onClosedGroupsChange: (closed: readonly string[]) =>
              onClosedGroupsChange?.(node.type, closed),
          })}
      contentOnly={contentOnly}
      single={appearanceOnly}
      itemKey={id}
      reveal={asked?.nodeId === id ? asked.list : undefined}
      stickyHeadings={stickyHeadings}
      styleAction={styleAction}
      advancedFooter={
        itemCss === undefined ? undefined : (
          <ItemCss
            session={session}
            node={node}
            target={target}
            component={component}
            services={itemCss}
          />
        )
      }
    />
  );
}
