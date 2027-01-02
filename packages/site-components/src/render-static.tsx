import {
  collectionPictures,
  imageValueSchema,
  type LayoutDoc,
  linkValueSchema,
  type NodeDoc,
  nodesIn,
  PICTURES,
  rewriteRichTextLinks,
  richTextFileLinks,
  type SiteCollection,
} from "@webforge/model";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { withAdvanced } from "./advanced.js";
import { NEED_SAME_LINK } from "./behaviours.js";
import { stringValue } from "./bindings.js";
import { TextAroundIs, useTextAroundKey } from "./box-text.js";
import { LATEST_POSTS, postsListed } from "./catalogue/latest-posts.js";
import { FooterColumnContext } from "./column-form.js";
import { type ComponentDef, type ComponentLibrary, undrawnFields } from "./component-def.js";
import { kindIn } from "./component-facts.js";
import { drawnFieldValues } from "./drawn-values.js";
import { belowHeaderOf, joinedHeaderOf } from "./joined-header.js";
import { leftOutBy } from "./left-out.js";
import { withLook } from "./looks.js";
import { pageHeadings } from "./main-heading.js";
import { RichText } from "./rich-text.js";
import type { BehaviourName, RenderContext, SlotComponent } from "./schema.js";
import { FirstShownItem } from "./section-items.js";
import { isShown } from "./shown-header.js";
import { spareHeightOf } from "./spare-height.js";

/** Options of {@link walkNodes} and {@link renderNodesToHtml}. */
type NodeListOptions = {
  /**
   * Include nodes hidden in Layers (F-ED-12). The export leaves them out (the default); the canvas
   * still shows them, dimmed, so its site CSS needs their classes (#142).
   */
  readonly includeHidden?: boolean;
  /**
   * Draw them as in a Footer column (5.39), where a section draws its column form: Advanced mode's
   * CSS tab draws an element there alone, as the export writes it.
   */
  readonly inFooterColumn?: boolean;
  /**
   * The top-level node that holds the one drawn, for one drawn alone (the CSS tab): it's told of the
   * text around it there (#2974), as the export draws it.
   */
  readonly heldBy?: NodeDoc;
};

/**
 * Which nodes `options` keeps: those the library can draw (`leftOutBy`), not hidden in Layers
 * unless `includeHidden`; with everything in them. A build has taken the others out already
 * (#2791), so this is for what draws or collects without one: the canvas's classes, the previews.
 */
const keeps =
  (options: NodeListOptions, library: ComponentLibrary) =>
  (node: NodeDoc): boolean =>
    (options.includeHidden === true || node.props.hidden !== true) &&
    leftOutBy(library.components, node) === undefined;

/**
 * Calls `visit` for every node in `nodes` and their slots, in document order, with the node holding
 * it (`parent`, none at the top). Hidden nodes and everything in them are skipped unless
 * `options.includeHidden`, so by default their media and behaviours aren't exported.
 */
export function walkNodes(
  nodes: readonly NodeDoc[],
  library: ComponentLibrary,
  visit: (node: NodeDoc, def: ComponentDef, parent?: NodeDoc) => void,
  options: NodeListOptions = {},
  parent?: NodeDoc,
): void {
  for (const node of nodes.filter(keeps(options, library))) {
    const def = kindIn(library.components, node.type);
    if (def === undefined) continue;
    visit(node, def, parent);
    for (const [name, field] of Object.entries(def.fields)) {
      if (field.kind === "slot") {
        walkNodes(nodesIn(node.props[name]), library, visit, options, node);
      }
    }
  }
}

const LINK_KINDS: ReadonlySet<string> = new Set(["link", "richtext"]);

/** The media ids that `nodes` use in `media` fields (image values), in a list's drawn items too. */
export function mediaUsedBy(nodes: readonly NodeDoc[], library: ComponentLibrary): Set<string> {
  const ids = new Set<string>();
  walkNodes(nodes, library, (node, def, parent) => {
    // A field the layout doesn't use isn't drawn: its picture isn't exported (#670).
    const hidden = undrawnFields(library, node, parent);
    for (const { name, value } of drawnFieldValues(def, node.props, PICTURES)) {
      if (hidden.has(name)) continue;
      const placed = imageValueSchema.safeParse(value);
      if (placed.success) ids.add(placed.data.mediaId);
    }
  });
  return ids;
}

/**
 * The pictures of the posts that `nodes`' Latest posts sections show, each of the collection it
 * lists by `posts` (the build's `RenderContext.posts`): a picture's build reads these, not every
 * post's (#2129). Every picture of each post shown, whether or not its card draws it.
 */
export function postPicturesShownBy(
  nodes: readonly NodeDoc[],
  library: ComponentLibrary,
  posts: (id?: string) => SiteCollection | undefined,
): Set<string> {
  const ids = new Set<string>();
  walkNodes(nodes, library, (node, def) => {
    if (node.type !== LATEST_POSTS) return;
    const values = { ...def.defaults, ...node.props };
    const collection = posts(stringValue(values.collection) || undefined);
    if (collection === undefined) return;
    for (const id of collectionPictures([{ items: postsListed(values, collection).shown }])) {
      ids.add(id);
    }
  });
  return ids;
}

/**
 * The Media ids of the documents that `nodes` link to in `link` fields and in rich text (1.28):
 * the export copies these, and only these, to `files/`.
 */
export function documentsLinkedBy(
  nodes: readonly NodeDoc[],
  library: ComponentLibrary,
): Set<string> {
  const ids = new Set<string>();
  walkNodes(nodes, library, (node, def, parent) => {
    const hidden = undrawnFields(library, node, parent);
    for (const { name, kind, value } of drawnFieldValues(def, node.props, LINK_KINDS)) {
      if (hidden.has(name)) continue;
      if (kind === "richtext" && typeof value === "string") {
        for (const link of richTextFileLinks(value)) ids.add(link.mediaId);
      }
      const link = kind === "link" ? linkValueSchema.safeParse(value) : null;
      if (link?.success === true && link.data.kind === "file") {
        ids.add(link.data.mediaId);
      }
    }
  });
  return ids;
}

/** The `webforge.js` behaviours that `nodes` need, in a stable order. */
export function behavioursUsedBy(
  nodes: readonly NodeDoc[],
  library: ComponentLibrary,
): BehaviourName[] {
  const names = new Set<BehaviourName>();
  walkNodes(nodes, library, (node, def, parent) => {
    for (const name of def.drawnBehaviours?.(node.props) ?? []) names.add(name);
    if (typeof def.behaviours !== "function") {
      for (const name of def.behaviours ?? []) names.add(name);
      return;
    }
    // A field it doesn't draw where it is asks for nothing: a section's entrance in a Footer
    // column, which draws its column form without it (#1334).
    const hidden = undrawnFields(library, node, parent);
    const values = Object.fromEntries(
      Object.entries({ ...def.defaults, ...node.props }).filter(([name]) => !hidden.has(name)),
    );
    const needed = def.behaviours(values);
    for (const name of needed) names.add(name);
  });
  if (NEED_SAME_LINK.some((name) => names.has(name))) names.add("same-link");
  return [...names].sort();
}

/** What rendering a list of nodes needs, passed down to the nodes in slots. */
type Rendering = {
  readonly library: ComponentLibrary;
  readonly context: RenderContext;
  readonly keep: (node: NodeDoc) => boolean;
  /** Told of the text around each node as it's drawn ({@link useTextAroundKey}). */
  readonly onTextAround?: (id: string, around: string) => void;
};

function renderNode(node: NodeDoc, rendering: Rendering): ReactNode {
  const { library, context } = rendering;
  const def = kindIn(library.components, node.type);
  if (def === undefined) return null;
  const { id, ...own } = node.props;
  // The theme's look for its kind under what it sets itself (3.12, CT-1).
  const props = withLook(own, node.type, context.looks);
  const values: Record<string, unknown> = { ...props };
  const slots: Record<string, SlotComponent> = {};
  // Only a page's own sections follow the theme's Animations (5.44): what a section holds is drawn
  // without them, so a section inside a Section moves with an entrance of its own alone, never as
  // well as the one around it.
  const inside =
    def.place === "section" && context.animations !== undefined
      ? { ...rendering, context: withoutAnimations(context) }
      : rendering;
  for (const [name, field] of Object.entries(def.fields)) {
    const value = props[name];
    if (field.kind === "richtext" && typeof value === "string" && def.stored === undefined) {
      // On the canvas the engine passes rich text as an editor element; here it is sanitised HTML,
      // its links to the site's pages pointing at their exported files (F-ED-18).
      values[name] = <RichText html={rewriteRichTextLinks(value, context.href)} />;
    } else if (field.kind === "slot") {
      const children = nodesIn(value);
      // As Puck's drop zone holds them on the canvas: in an element of their own, if it is styled.
      slots[name] = ({ className, as: List, role }) => {
        if (List !== undefined) {
          return (
            <List className={className} role={role}>
              {renderItems(children, inside)}
            </List>
          );
        }
        return className === undefined ? (
          renderItems(children, inside)
        ) : (
          <div className={className}>{renderItems(children, inside)}</div>
        );
      };
    }
  }
  return withAdvanced(def.render({ id, values, slots, context }), props.advanced);
}

/**
 * `context` without the theme's Animations (5.44): for what a section holds, and for the Header and
 * Footer, whose sections move only with an entrance of their own (#2183). Only a page's own sections
 * follow the theme.
 */
export function withoutAnimations(context: RenderContext): RenderContext {
  const { animations: _theme, ...rest } = context;
  return rest;
}

function renderNodes(nodes: readonly NodeDoc[], rendering: Rendering): ReactNode[] {
  return nodes
    .filter(rendering.keep)
    .map((node) => <StaticNode key={node.props.id} node={node} rendering={rendering} />);
}

/** The nodes in a slot: as {@link renderNodes}, each kind that asks told whether it's the first. */
function renderItems(nodes: readonly NodeDoc[], rendering: Rendering): ReactNode[] {
  return nodes.filter(rendering.keep).map((node, index) => {
    const drawn = <StaticNode key={node.props.id} node={node} rendering={rendering} />;
    return kindIn(rendering.library.components, node.type)?.asksIfFirst === true ? (
      <FirstShownItem key={node.props.id} first={index === 0}>
        {drawn}
      </FirstShownItem>
    ) : (
      drawn
    );
  });
}

function StaticNode(props: { readonly node: NodeDoc; readonly rendering: Rendering }) {
  props.rendering.onTextAround?.(props.node.props.id, useTextAroundKey());
  return <>{renderNode(props.node, props.rendering)}</>;
}

/**
 * `context` with the page's `pageHeading` (#1173): the section whose title is its main heading,
 * where `regions`, its Header, content and Footer as they are drawn, have none of their own. The
 * canvas takes it from {@link pageHeadings} too.
 */
function withPageHeading(
  regions: {
    readonly header: readonly NodeDoc[];
    readonly content: readonly NodeDoc[];
    readonly footer: readonly NodeDoc[];
  },
  library: ComponentLibrary,
  context: RenderContext,
): RenderContext {
  const { pageHeading: _was, ...rest } = context;
  const { promoted } = pageHeadings(
    [regions.header, regions.content, regions.footer],
    (type) => library.components[type],
  );
  return promoted === undefined ? rest : { ...rest, pageHeading: promoted };
}

/** A page as static HTML: the Header and Footer it shows, and its own content. */
export type RenderedPage = {
  readonly header: string;
  readonly main: string;
  readonly footer: string;
  /**
   * One of its sections takes the height left over where the page is shorter than the window
   * (`RenderContext.spareHeight`): its `<main>` must be a column for that.
   */
  readonly mainColumn: boolean;
};

/** The contexts a page's Header, content and Footer are drawn with ({@link pageContexts}). */
export type PageContexts = {
  readonly header: RenderContext;
  readonly content: RenderContext;
  readonly footer: RenderContext;
};

/**
 * The contexts `regions`, a page's Header, content and Footer, are drawn with (#2322): the page's
 * main heading where it has none of its own (#1173); the Header on its first section (HH-1) and a
 * first section filling the window under the Header's own band (HH-4), which the Header and the
 * content both draw; the first section, whose picture loads first (3.15, SEO-4); and the one that takes a
 * short page's spare height (#2809). What the
 * page's Header and first section are is found here, for this page, never taken from `context`:
 * one the canvas made for the page it shows would be another page's (#2311). The Header's and
 * Footer's sections don't follow the theme's Animations (#2183). {@link renderPage} draws a page
 * with these, and the export's single elements (`itemHtml`) theirs.
 */
export function pageContexts(
  regions: {
    readonly header: readonly NodeDoc[];
    readonly content: readonly NodeDoc[];
    readonly footer: readonly NodeDoc[];
  },
  library: ComponentLibrary,
  context: RenderContext,
): PageContexts {
  const first = regions.content.find(isShown)?.props.id;
  const {
    joinedHeader: _was,
    belowHeader: _below,
    footerColumns: _columns,
    spareHeight: _spare,
    ...shown
  } = withPageHeading(regions, library, context);
  const joined = joinedHeaderOf(regions, library, context.looks);
  const below = belowHeaderOf(regions, library, context.looks);
  const placed = {
    ...shown,
    ...(joined === undefined ? {} : { joinedHeader: joined }),
    ...(below === undefined ? {} : { belowHeader: below }),
  };
  const spare = spareHeightOf(regions, library, context);
  return {
    header: withoutAnimations(placed),
    content: {
      ...placed,
      ...(typeof first === "string" ? { firstSection: first } : {}),
      ...(spare === undefined ? {} : { spareHeight: spare }),
    },
    footer: withoutAnimations(shown),
  };
}

/** How the Header and Footer get their pictures' files, where not as the page ({@link renderPage}). */
export type RegionImages = {
  readonly [Region in keyof LayoutDoc]: RenderContext["image"];
};

/**
 * Renders a page to static HTML (ADR 0005): its `content`, and the `header` and `footer` it shows
 * (none where its Page Settings hide them), each with {@link renderNodesToHtml} and its context
 * from {@link pageContexts}. The one static renderer: the export builds every page with it, from
 * the same render functions the canvas draws with, so the two never differ. `images`, where given,
 * is the Header's and Footer's `image` in place of `context`'s, so the export knows which one asked.
 */
export function renderPage(
  regions: {
    readonly header: readonly NodeDoc[];
    readonly content: readonly NodeDoc[];
    readonly footer: readonly NodeDoc[];
  },
  library: ComponentLibrary,
  context: RenderContext,
  images?: RegionImages,
): RenderedPage {
  const contexts = pageContexts(regions, library, context);
  const draw = (region: keyof LayoutDoc) =>
    renderNodesToHtml(regions[region], library, {
      ...contexts[region],
      image: images?.[region] ?? context.image,
    });
  return {
    header: draw("header"),
    main: renderNodesToHtml(regions.content, library, contexts.content),
    footer: draw("footer"),
    mainColumn: contexts.content.spareHeight !== undefined,
  };
}

/**
 * Renders a list of nodes (a page's content, or the Header or Footer) to static HTML, without any
 * editor wrappers or edit-only previews, and without hidden nodes unless `options.includeHidden`.
 * A node the library can't draw is left out ({@link leftOutBy}).
 */
export function renderNodesToHtml(
  nodes: readonly NodeDoc[],
  library: ComponentLibrary,
  context: RenderContext,
  options: NodeListOptions = {},
): string {
  // Edit-only previews are the canvas's: a site never shows one (UX-26).
  const { previews: _previews, ...exported } = context;
  const rendering: Rendering = {
    library,
    context: exported,
    // Every list drawn is filtered by it, so each node left out is told of as the render meets it.
    keep: keeps(options, library),
  };
  const markup = (list: readonly NodeDoc[], how: Rendering, around?: string) => {
    const drawn = renderNodes(list, how);
    const placed =
      around === undefined ? drawn : <TextAroundIs around={around}>{drawn}</TextAroundIs>;
    return renderToStaticMarkup(
      options.inFooterColumn === true ? (
        <FooterColumnContext value>{placed}</FooterColumnContext>
      ) : (
        placed
      ),
    );
  };
  const { heldBy } = options;
  if (heldBy === undefined) return markup(nodes, rendering);
  const texts = new Map<string, string>();
  markup([heldBy], { ...rendering, onTextAround: (id, around) => texts.set(id, around) });
  return markup(nodes, rendering, texts.get(nodes[0]?.props.id ?? ""));
}
