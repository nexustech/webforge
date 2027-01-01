import {
  type ComponentConfig,
  type Config,
  createUsePuck,
  type Field,
  type PuckContext,
} from "@puckeditor/core";
import type { Extensions } from "@tiptap/core";
import { t } from "@webforge/i18n";
import { type ExampleMarks, HIDDEN_ATTRIBUTE, isChildList, type NodeDoc } from "@webforge/model";
import {
  type ComponentDef,
  type ComponentLibrary,
  EDITOR_RENDER_CONTEXT,
  type FieldDef,
  FirstShownItem,
  filledDrawing,
  hasElementRoot,
  onlyPricesMarked,
  ownDrawingElement,
  type RenderContext,
  useTextAroundKey,
  withAdvanced,
  withLook,
} from "@webforge/site-components";
import {
  type ComponentType,
  cloneElement,
  Fragment,
  type ReactNode,
  useState,
  useSyncExternalStore,
} from "react";
import { hasExamples } from "./examples.js";
import { ownNotice } from "./own-notice.js";
import {
  EXAMPLE_ATTRIBUTE,
  LEFT_OUT_ATTRIBUTE,
  NOTE_ATTRIBUTE,
  SECTIONS_ZONE_CLASS,
} from "./puck-dom.js";
import {
  type ContextTracker,
  createContextTracker,
  fixedRenderContext,
  type RenderContextSource,
} from "./render-context-store.js";
import { FormatToolbar, richTextField } from "./rich-text.js";
import { ROOT_ZONE } from "./tree.js";
import {
  NO_UNPUBLISHED_ACTIONS,
  type UnpublishedActions,
  UnpublishedBadge,
} from "./unpublished-badge.js";

/**
 * What rich text being edited has: the format toolbar over it, as Puck takes it, and the editor's
 * extensions (the text keys).
 */
export type RichTextTools = {
  readonly toolbar: Parameters<typeof richTextField>[2];
  readonly extensions: Extensions;
};

const DEFAULT_RICH_TEXT_TOOLS: RichTextTools = { toolbar: FormatToolbar, extensions: [] };

function toPuckField(field: FieldDef, richText: RichTextTools): Field {
  switch (field.kind) {
    case "text":
      return { type: "text", label: field.label, contentEditable: field.inline ?? false };
    case "richtext":
      return richTextField(
        field.label,
        field.inline ?? true,
        richText.toolbar,
        richText.extensions,
      );
    case "select":
      return { type: "select", label: field.label, options: [...field.options] };
    case "media":
    case "pages":
    case "code":
    case "link":
    case "icon":
    // The Edit panel (1.14) edits these; Puck only needs to know the field exists.
    case "toggle":
    case "slider":
    case "color":
    case "spacing":
    case "box":
    case "list":
      return { type: "text", label: field.label };
    case "slot":
      return {
        type: "slot",
        label: field.label,
        ...(field.allow === undefined ? {} : { allow: [...field.allow] }),
      };
  }
}

/** Gives the rich-text editors of a node a new identity; see {@link toPuckConfig}. */
export type EditorRevision = (nodeId: string) => number;

/** A node's props as they're stored: Puck draws an inline text's editor, not its words. */
export type StoredProps = (nodeId: string) => Readonly<Record<string, unknown>> | undefined;

function toPuckComponent(
  type: string,
  def: ComponentDef,
  revision: EditorRevision,
  context: RenderContextSource,
  richText: RichTextTools,
  unpublished: UnpublishedActions,
  stored: StoredProps,
): ComponentConfig {
  const fieldsOfKind = (kind: FieldDef["kind"]) =>
    Object.entries(def.fields)
      .filter(([, field]) => field.kind === kind)
      .map(([name]) => name);
  const slotNames = fieldsOfKind("slot");
  // A site's own component shows its rich text in what the hidden view drew (C5), so it needs it as
  // it's stored: Puck would hand it an editor.
  const isOwn = def.stored !== undefined;
  const richTextNames = isOwn ? [] : fieldsOfKind("richtext");
  const fields: Record<string, Field> = Object.fromEntries(
    Object.entries(def.fields).map(([name, field]) => [
      name,
      isOwn && field.kind === "richtext"
        ? { type: "text", label: field.label }
        : toPuckField(field, richText),
    ]),
  );
  if (Object.values(def.fields).some((field) => field.kind === "text" && field.bindable)) {
    // Puck walks a prop it has no field for with the element's own fields, so it would take
    // `bindings.text` for the inline `text` field and put its editor there. An object field with
    // no fields of its own keeps the bindings as they are (1.17).
    fields.bindings = { type: "object", objectFields: {} };
  }
  if (
    Object.values(def.fields).some(
      (field) => field.kind === "text" || field.kind === "richtext" || field.kind === "list",
    )
  ) {
    // The same for the fields marked as holding an example (#1228): `examples.text` is no field,
    // nor is a list item's `items.k3f.text`.
    fields.examples = { type: "object", objectFields: {} };
  }
  const draw = (props: Record<string, unknown>, context: RenderContext) => {
    // *Hide while editing* (UX-23, #864): not drawn on the canvas, and still exported. Layers
    // lists it, to select it or show it again.
    if (props.editorHidden === true) return null;
    const { puck, id: rawId, ...own } = props;
    // The theme's look for its kind under what it sets itself (3.12, CT-1), as the export does.
    const values = withLook(own, type, context.looks);
    const id = typeof rawId === "string" ? rawId : "";
    for (const name of richTextNames) {
      values[name] = <Fragment key={revision(id)}>{values[name] as ReactNode}</Fragment>;
    }
    const slots = Object.fromEntries(
      slotNames
        .map((name) => [name, values[name]] as const)
        .filter((entry): entry is readonly [string, SlotType] => typeof entry[1] === "function")
        .map(([name, Slot]) => [name, droppingAsLaidOut(Slot)] as const),
    );
    // One of the site's own components with nothing to show says why in its place (C1, C4). It's
    // filled here once for both, not by its `render` too: it can hold a lot of text.
    const shown = isOwn ? filledDrawing(def, { id, values, context }) : undefined;
    const output =
      (isOwn ? ownNotice(def, shown) : undefined) ??
      withAdvanced(
        isOwn
          ? ownDrawingElement(shown, def.place === "section")
          : def.render({ id, values, slots, context }),
        values.advanced,
      );
    const isLeftOut = shown !== undefined && "html" in shown && shown.leftOut === true;
    const left = isLeftOut ? markedWith(output, LEFT_OUT_ATTRIBUTE) : output;
    const marked = values.hidden === true ? markedHidden(left) : left;
    const noted = typeof values.note === "string" ? markedWith(marked, NOTE_ATTRIBUTE) : marked;
    // A text holding an example (#1228): outlined until the person checks it.
    // Not its price alone (#3068): a menu would be all outlines. Its bar still has the chip.
    const drawn =
      hasExamples(values.examples) &&
      !onlyPricesMarked(
        type,
        def,
        values.examples as ExampleMarks,
        (name) => stored(id)?.[name],
        context.language,
      )
        ? markedExample(noted)
        : noted;
    // Set to Don't Publish: its badge after it, in Puck's wrapper, so the element is still the
    // wrapper's first, which the canvas measures (#1512). Only while Puck edits: drawn without it,
    // as in a test, there is no selection to offer Show for.
    return values.hidden === true && (puck as PuckContext | undefined)?.isEditing === true ? (
      <>
        {drawn}
        <UnpublishedBadge id={id} actions={unpublished} />
      </>
    ) : (
      drawn
    );
  };
  return {
    label: def.label,
    fields,
    defaultProps: withoutChildIds(def.defaults),
    render: (props: Record<string, unknown>) => {
      const drawn = <Drawn props={props} draw={draw} context={context} />;
      // Drawn without Puck's editor, as in a test, there is no list to be first in.
      return def.asksIfFirst === true &&
        typeof props.id === "string" &&
        (props.puck as PuckContext | undefined)?.isEditing === true ? (
        <TellFirst id={props.id}>{drawn}</TellFirst>
      ) : (
        drawn
      );
    },
  };
}

/** A slot as Puck passes it to `render`: its drop zone, taking the drop zone's props. */
type SlotType = ComponentType<{ readonly className?: string; readonly collisionAxis?: "dynamic" }>;

/** Each Puck slot with its wrapper, so the wrapper is as stable as Puck's slot is. */
const slotsDroppingAsLaidOut = new WeakMap<SlotType, SlotType>();

/**
 * `Slot`, dropping into wrapping flex rows as into a grid (#1372). Puck reads a flex row's drop
 * zone as running left to right only, and a grid's as both ways. Rows of cards that wrap
 * (`CARD_ROWS`) sit one above another, and stack on a phone, so a drop along the row alone would
 * land on the wrong side of a card above or below.
 */
function droppingAsLaidOut(Slot: SlotType): SlotType {
  const known = slotsDroppingAsLaidOut.get(Slot);
  if (known !== undefined) return known;
  const wrapped: SlotType = (props) => (
    <Slot
      {...props}
      {...(props.className?.split(" ").includes("flex-wrap") ? { collisionAxis: "dynamic" } : {})}
    />
  );
  slotsDroppingAsLaidOut.set(Slot, wrapped);
  return wrapped;
}

/**
 * One component on the canvas, drawn with the render context (#727). It follows the parts of the
 * context it read as it last drew, and draws again only when one of them changes, or its props.
 */
function Drawn({
  props,
  draw,
  context,
}: {
  readonly props: Record<string, unknown>;
  readonly draw: (props: Record<string, unknown>, context: RenderContext) => ReactNode;
  readonly context: RenderContextSource;
}) {
  const [tracker] = useState(() => createContextTracker(context));
  const version = useSyncExternalStore(tracker.subscribe, tracker.snapshot, tracker.snapshot);
  // A component's `render` reads this from React's context (#2974), which a memoised call misses.
  const textAround = useTextAroundKey();
  return <>{drawWith(tracker, draw, props, version, textAround)}</>;
}

/**
 * `draw` with a context that records what it reads. `version` is what changes when a part read
 * changes, and `textAround` the colour of the text around, so a memoised call draws again then.
 */
function drawWith(
  tracker: ContextTracker,
  draw: (props: Record<string, unknown>, context: RenderContext) => ReactNode,
  props: Record<string, unknown>,
  _version: number,
  _textAround: string,
): ReactNode {
  return draw(props, tracker.track());
}

/**
 * A hidden element's output (Layers' Hide, F-ED-12), marked so the canvas shows it dimmed: it stays
 * on the canvas, and selectable, so it can be shown again. The export leaves it out instead.
 * Output whose root isn't an HTML element is left as it is.
 */
function markedHidden(output: ReactNode): ReactNode {
  return markedWith(output, HIDDEN_ATTRIBUTE);
}

/**
 * `output` marked as holding an example (#1228): its root with {@link EXAMPLE_ATTRIBUTE} when it's
 * an HTML element; otherwise (a component's own view, such as a Testimonial's) a hidden marker
 * after it, by which the canvas outlines Puck's wrapper around it. After it, so the element is
 * still its wrapper's first, which the canvas measures.
 */
function markedExample(output: ReactNode): ReactNode {
  if (hasElementRoot(output)) {
    return markedWith(output, EXAMPLE_ATTRIBUTE);
  }
  return (
    <>
      {output}
      <span hidden {...{ [EXAMPLE_ATTRIBUTE]: "" }} />
    </>
  );
}

/** `output` with the empty attribute `attribute`, if its root is an HTML element. */
function markedWith(output: ReactNode, attribute: string): ReactNode {
  return hasElementRoot(output)
    ? cloneElement(output, { [attribute]: "" } as Record<string, unknown>)
    : output;
}

/** `node` and the elements in its slots without their ids. */
function withoutIds(node: NodeDoc): Omit<NodeDoc, "props"> & { props: Record<string, unknown> } {
  const { id: _id, ...props } = node.props;
  return { type: node.type, props: withoutChildIds(props) };
}

/**
 * A component's defaults with the elements in its slots (a Columns' columns, a List's items) left
 * without ids, so Puck gives each placed copy ids of its own: it keeps an id a default has.
 */
function withoutChildIds(defaults: Readonly<Record<string, unknown>>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(defaults).map(([name, value]) => [
      name,
      isChildList(value) ? value.map(withoutIds) : value,
    ]),
  );
}

/**
 * An empty page's next step on the canvas (#1012): whether the page shown has no sections, and what
 * its *Add Your First Section…* button does.
 */
export type EmptyPage = { readonly shown: () => boolean; readonly add: () => void };

/**
 * Tells item `id` whether it's the first of its list that a visitor sees (#1542), as the export
 * does: one set to *Don't Publish* before it doesn't count, and is never the first itself.
 */
function TellFirst({ id, children }: { readonly id: string; readonly children: ReactNode }) {
  const first = usePuckState((state) => {
    const at = state.getSelectorForId(id);
    // One being deleted with others is still in Puck's index for a moment, at -1: told it was the
    // first, it would open, and an Accordion with one open at a time would close the real first.
    if (at === undefined || at.index < 0) return false;
    const isShownAt = (index: number) =>
      state.getItemBySelector({ zone: at.zone, index })?.props.hidden !== true;
    for (let index = 0; index < at.index; index += 1) if (isShownAt(index)) return false;
    return isShownAt(at.index);
  });
  return <FirstShownItem first={first}>{children}</FirstShownItem>;
}

/** No empty page's button: for a canvas that offers none. */
const NO_EMPTY_PAGE: EmptyPage = { shown: () => false, add: () => undefined };

const usePuckState = createUsePuck();

/**
 * *Add Your First Section…* on a page with no sections (#1012). Drawn again whenever Puck's
 * content changes, which doesn't draw the page's root again by itself.
 */
function EmptyPageButton({ emptyPage }: { readonly emptyPage: EmptyPage }) {
  usePuckState((state) => state.appState.data.content.length);
  if (!emptyPage.shown()) return null;
  return (
    <div className="wf-empty-page">
      <button type="button" className="wf-empty-page__add" onClick={emptyPage.add}>
        {t("canvas.addFirstSection")}
      </button>
    </div>
  );
}

/**
 * Translates Webforge's component library into a Puck config.
 *
 * `revision` keys each node's inline rich-text editors. Puck's editor ignores a value change from
 * outside while it believes the user's last keystrokes are still being saved, which can swallow
 * the first undo after a text session; the engine bumps the revision to remount the editor with
 * the right content instead (ADR 0004).
 *
 * `context` is what the components render with. Each component follows the parts of it it read,
 * and draws again when one of them changes (a theme's look, a Media image, Site Settings), with the
 * config as it was (#727). `richText` is what rich text being edited has: the format toolbar over
 * it, and the editor's extensions. `unpublished` is what an element's *Not published* badge can
 * do (#1512), and `stored` gives an element's props as the app has them.
 */
export function toPuckConfig(
  library: ComponentLibrary,
  revision: EditorRevision = () => 0,
  context: RenderContextSource = fixedRenderContext(() => EDITOR_RENDER_CONTEXT),
  richText: RichTextTools = DEFAULT_RICH_TEXT_TOOLS,
  emptyPage: EmptyPage = NO_EMPTY_PAGE,
  unpublished: UnpublishedActions = NO_UNPUBLISHED_ACTIONS,
  stored: StoredProps = () => undefined,
): Config {
  // The page's top level takes sections only (F-ED-1): elements go inside them, and the shared
  // Header and Footer and an FAQ's questions are never added there. Puck then shows no drop place
  // for anything else between sections, whether dragged from the Add panel or the canvas.
  const sections = Object.entries(library.components)
    .filter(([, def]) => def.place === "section")
    .map(([type]) => type);
  return {
    root: {
      // No page-level fields yet (Puck's default root has a "title" field).
      fields: {},
      // Puck's own top level when not editing (static HTML). While editing, the page's drop zone
      // is marked (SECTIONS_ZONE_CLASS), so a theme's alternating sections show on the canvas too,
      // where each section is in a wrapper of Puck's (2.13d, CANVAS_EVEN_SECTIONS).
      render: ({ puck, children }: { puck: PuckContext; children: ReactNode }) => (
        <>
          {puck.isEditing
            ? puck.renderDropZone({
                zone: ROOT_ZONE,
                allow: sections,
                className: SECTIONS_ZONE_CLASS,
              })
            : children}
          {/* A page with no sections shows its next step where they'd go (#1012). */}
          {puck.isEditing && emptyPage !== NO_EMPTY_PAGE ? (
            <EmptyPageButton emptyPage={emptyPage} />
          ) : null}
        </>
      ),
    },
    components: Object.fromEntries(
      Object.entries(library.components).map(([type, def]) => [
        type,
        toPuckComponent(type, def, revision, context, richText, unpublished, stored),
      ]),
    ),
  };
}

/** Field kinds whose edits form a text-editing session (D1). */
export function isTextField(library: ComponentLibrary, type: string, field: string): boolean {
  const kind = library.components[type]?.fields[field]?.kind;
  return kind === "text" || kind === "richtext";
}
