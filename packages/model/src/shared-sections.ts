import { z } from "zod";
import {
  anchorsIn,
  LAYER_NAME_MAX,
  type LayoutDoc,
  NOTE_MAX,
  type NodeAdvanced,
  type NodeDoc,
  nodeDocSchema,
  storedAdvancedSchema,
  withoutUnsafeKeys,
} from "./documents.js";
import { newId, type SharedSectionId, sharedSectionIdSchema } from "./ids.js";
import { ANCHOR_ID_MAX } from "./link.js";
import { isChildList } from "./node-tree.js";

/**
 * Shared sections (F-ED-23, C5): a section saved once under a name and placed on any page, more
 * than once if needed, as linked copies. A page holds a copy node that refers to the shared
 * section by id; editing any copy edits the shared section, so every copy changes at once.
 */
export type SharedSection = {
  readonly id: SharedSectionId;
  /** The name the person gave it: the Add panel lists it, and undo labels and the banner name it. */
  readonly name: string;
  /** The section itself, with everything in it. */
  readonly section: NodeDoc;
};

/**
 * Where an element is kept when that isn't a page's own content: the Header or Footer, or a shared
 * section. The AI commands' `location` is a page or one of these, and so is what the assistant is
 * told is selected (#2818).
 */
export const sharedPlaceSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("layout"), part: z.enum(["header", "footer"]) }),
  z.strictObject({ kind: z.literal("shared"), sharedSectionId: sharedSectionIdSchema }),
]);

/** The node type of a linked copy of a shared section. */
export const SHARED_COPY_TYPE = "SharedSectionCopy";

/** A linked copy of a shared section on a page: where it is, and which section it shows. */
export type SharedCopyNode = {
  readonly type: typeof SHARED_COPY_TYPE;
  readonly props: {
    readonly id: string;
    readonly sharedSectionId: SharedSectionId;
    /**
     * Makes this copy's anchors its own (`hours-2` for the section's `hours`) when another copy
     * on the page already has the section's anchors. Given when the copy is placed and kept, so
     * reordering copies never changes where a link goes.
     */
    readonly anchorSuffix?: string;
    /** Its name in Layers, shown for its section there (F-ED-12). */
    readonly layerName?: string | undefined;
    /** *Don't publish* in Layers: this copy dimmed on the canvas and left out of the export. */
    readonly hidden?: boolean | undefined;
    /** *Hide while editing* in Layers (UX-23): this copy not drawn on the canvas, and exported. */
    readonly editorHidden?: boolean | undefined;
    /** Its note (UX-17): the copy's own, shown for its section, as its Layers name is. */
    readonly note?: string | undefined;
    /** Kept as any node may have it; the copy shows its shared section's own. */
    readonly advanced?: NodeAdvanced | undefined;
  };
};

/** Whether `node` is a linked copy of a shared section. */
export function isSharedCopy(node: NodeDoc): node is NodeDoc & SharedCopyNode {
  return (
    node.type === SHARED_COPY_TYPE &&
    sharedSectionIdSchema.safeParse(node.props.sharedSectionId).success
  );
}

/** Whether `nodes`, or anything in their slots, include a linked copy, valid or not. */
export function containsCopy(nodes: readonly NodeDoc[]): boolean {
  return nodes.some(
    (node) =>
      node.type === SHARED_COPY_TYPE ||
      Object.values(node.props).some((value) => isChildList(value) && containsCopy(value)),
  );
}

/** A copy node as files and IPC carry it: its suffix goes into HTML ids, so digits only. */
const sharedCopyNodeSchema = z.strictObject({
  type: z.literal(SHARED_COPY_TYPE),
  props: z.strictObject({
    id: z.string().min(1),
    sharedSectionId: sharedSectionIdSchema,
    anchorSuffix: z
      .string()
      .regex(/^[1-9][0-9]{0,5}$/)
      .optional(),
    // What Layers sets on any node: renaming or hiding a copy (F-ED-12).
    layerName: z.string().max(LAYER_NAME_MAX).optional(),
    hidden: z.boolean().optional(),
    editorHidden: z.boolean().optional(),
    note: z.string().min(1).max(NOTE_MAX).optional(),
    advanced: storedAdvancedSchema.optional(),
  }),
});

/** A problem with the copies on a page, and where it is in the page's content. */
type CopyIssue = { readonly message: string; readonly path: PropertyKey[] };

/**
 * The problems with the linked copies in `content`, a page's top level: each copy is a valid copy
 * node, only at the top level (only that is expanded, F-ED-23), and two copies of one section never
 * share a suffix, which would give the page two elements with one anchor.
 */
export function copyIssues(content: readonly NodeDoc[]): CopyIssue[] {
  const issues: CopyIssue[] = [];
  const suffixes = new Set<string>();
  content.forEach((node, index) => {
    if (node.type !== SHARED_COPY_TYPE) {
      if (containsCopy([node])) {
        issues.push({
          message: "A copy of a shared section can only be at the top of a page",
          path: [index],
        });
      }
      return;
    }
    const parsed = sharedCopyNodeSchema.safeParse(node);
    if (!parsed.success) {
      issues.push({ message: "Not a valid copy of a shared section", path: [index] });
      return;
    }
    const { sharedSectionId, anchorSuffix } = parsed.data.props;
    const key = `${sharedSectionId} ${anchorSuffix ?? ""}`;
    if (suffixes.has(key)) {
      issues.push({
        message: "Two copies of a shared section have the same anchors",
        path: [index],
      });
    }
    suffixes.add(key);
  });
  return issues;
}

/** The longest name a shared section may have. */
export const SHARED_SECTION_NAME_MAX = 100;

const sharedSectionSchema = z.strictObject({
  id: sharedSectionIdSchema,
  name: z.string().trim().min(1).max(SHARED_SECTION_NAME_MAX),
  section: nodeDocSchema,
});

/**
 * Whether two shared section names are the same name: the Add panel lists shared sections by
 * name, so no two may share one, whatever its spaces around it or its capitals.
 */
export function sameSharedName(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/** The shared section in `shared` called `name`, other than `except`, if there is one. */
export function sharedSectionNamed(
  shared: Readonly<Record<SharedSectionId, SharedSection>>,
  name: string,
  except?: SharedSectionId,
): SharedSection | undefined {
  return Object.values(shared).find(
    (entry) => entry.id !== except && sameSharedName(entry.name, name),
  );
}

/**
 * The site's shared sections, by id. A shared section holds no copy of another, so editing one
 * never changes another (F-ED-23).
 */
export const sharedSectionsDocSchema: z.ZodType<Record<SharedSectionId, SharedSection>> =
  withoutUnsafeKeys(
    z.record(sharedSectionIdSchema, sharedSectionSchema).superRefine((shared, ctx) => {
      const named = new Set<string>();
      for (const [key, entry] of Object.entries(shared)) {
        const name = entry.name.toLowerCase();
        if (named.has(name)) {
          ctx.addIssue({
            code: "custom",
            message: `Two shared sections are called "${entry.name}"`,
            path: [key, "name"],
          });
        }
        named.add(name);
        if (entry.id !== key) {
          ctx.addIssue({
            code: "custom",
            message: `Shared section "${key}" has the id "${entry.id}"`,
            path: [key, "id"],
          });
        }
        if (containsCopy([entry.section])) {
          ctx.addIssue({
            code: "custom",
            message: "A shared section can't hold a copy of a shared section",
            path: [key, "section"],
          });
        }
      }
    }),
  );

/** The site's shared sections, by id. */
export type SharedSectionsDoc = Readonly<Record<SharedSectionId, SharedSection>>;

/**
 * Whether `id` is one of `sections`, as a shared section's id: never a property every object has,
 * such as `constructor`, for an id read from a place or an AI app's command (R10).
 */
export const isSharedSectionIn = (sections: SharedSectionsDoc, id: string): id is SharedSectionId =>
  Object.hasOwn(sections, id);

/** Shared section `id` of `sections`, if it has one (see {@link isSharedSectionIn}). */
export const sharedSectionOf = (
  sections: SharedSectionsDoc,
  id: string,
): SharedSection | undefined => (isSharedSectionIn(sections, id) ? sections[id] : undefined);

/** The id an element of a shared section has in a copy: unique on the page, whatever copy it is in. */
export function copiedNodeId(copyId: string, nodeId: string): string {
  return `${copyId}~${nodeId}`;
}

/**
 * The id in its shared section of `nodeId`, an element shown in copy `copyId`: what
 * {@link copiedNodeId} made it from. `nodeId` itself for one added in the copy, which has no such id.
 */
export function nodeIdInShared(copyId: string, nodeId: string): string {
  const prefix = copiedNodeId(copyId, "");
  return nodeId.startsWith(prefix) ? nodeId.slice(prefix.length) : nodeId;
}

/**
 * The anchor a copy with `suffix` gives the shared section's `anchor`: `hours-2` for `hours`. A long
 * anchor is shortened first, so the copy's is never longer than an anchor may be.
 */
export function copiedAnchor(anchor: string, suffix: string | undefined): string {
  if (suffix === undefined) return anchor;
  const end = `-${suffix}`;
  return `${anchor.slice(0, ANCHOR_ID_MAX - end.length).replace(/-+$/, "")}${end}`;
}

/** `node` and everything in it, as it shows in the copy `copy`: ids and anchors its own. */
function inCopy(node: NodeDoc, copy: SharedCopyNode): NodeDoc {
  const props: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(node.props)) {
    props[name] = isChildList(value) ? value.map((item) => inCopy(item, copy)) : value;
  }
  props.id = copiedNodeId(copy.props.id, node.props.id);
  const advanced = node.props.advanced;
  if (advanced?.anchorId !== undefined) {
    props.advanced = {
      ...advanced,
      anchorId: copiedAnchor(advanced.anchorId, copy.props.anchorSuffix),
    };
  }
  return { type: node.type, props: props as NodeDoc["props"] };
}

/**
 * The section copy `copy` shows: its shared section's `section`, ids and anchors its own, under
 * the copy's Layers name, and hidden as the copy is (F-ED-12, UX-23): dimmed on the canvas and
 * left out of the export when it isn't published, not drawn on the canvas while editing.
 */
function shownBy(section: NodeDoc, copy: SharedCopyNode): NodeDoc {
  const shown = inCopy(section, copy);
  const { layerName, hidden, editorHidden, note } = copy.props;
  if (layerName !== undefined) shown.props.layerName = layerName;
  if (note !== undefined) shown.props.note = note;
  if (hidden === true) shown.props.hidden = true;
  if (editorHidden === true) shown.props.editorHidden = true;
  return shown;
}

/**
 * `nodes` with every linked copy shown as its shared section (F-ED-23): what the page shows, on
 * the canvas and in the export. A copy of a shared section that isn't there shows nothing.
 */
export function expandSharedCopies(
  nodes: readonly NodeDoc[],
  shared: SharedSectionsDoc,
): NodeDoc[] {
  return nodes.flatMap((node) => {
    if (!isSharedCopy(node)) return [node];
    const entry = Object.hasOwn(shared, node.props.sharedSectionId)
      ? shared[node.props.sharedSectionId]
      : undefined;
    return entry === undefined ? [] : [shownBy(entry.section, node)];
  });
}

/**
 * Every anchor in use on a page with `content`: its own sections', its copies' as they show them,
 * and the Header's and Footer's.
 */
export function pageAnchors(
  content: readonly NodeDoc[],
  shared: SharedSectionsDoc,
  layout: LayoutDoc,
): Set<string> {
  return anchorsIn([...layout.header, ...expandSharedCopies(content, shared), ...layout.footer]);
}

/** The copy in `content`, a page's top level, that shows the element the canvas calls `nodeId`. */
export function copyHolding(
  content: readonly NodeDoc[],
  nodeId: string,
): (NodeDoc & SharedCopyNode) | undefined {
  return content
    .filter(isSharedCopy)
    .find((copy) => nodeId.startsWith(copiedNodeId(copy.props.id, "")));
}

/**
 * A new linked copy of shared section `id` to place among `content`, a page's top level (the Add
 * panel, a paste). The first copy of a section on a page keeps its anchors; another gets the
 * lowest suffix no copy there has (`2`, `3`…), kept for good, so each copy can be linked to. A
 * suffix that would give the copy an anchor the page already has (`hours-2` from the link dialog,
 * or the Header's) is skipped.
 */
export function newSharedCopy(
  content: readonly NodeDoc[],
  id: SharedSectionId,
  shared: SharedSectionsDoc,
  layout: LayoutDoc,
): SharedCopyNode {
  const used = new Set(
    content
      .filter((node) => isSharedCopy(node) && node.props.sharedSectionId === id)
      .map((node) => node.props.anchorSuffix),
  );
  const section = Object.hasOwn(shared, id) ? shared[id]?.section : undefined;
  const anchors = section === undefined ? [] : [...anchorsIn([section])];
  const taken = pageAnchors(content, shared, layout);
  const free = (suffix: string | undefined) =>
    !used.has(suffix) && anchors.every((anchor) => !taken.has(copiedAnchor(anchor, suffix)));
  let suffix: string | undefined;
  for (let next = 2; !free(suffix); next++) suffix = String(next);
  return {
    type: SHARED_COPY_TYPE,
    props: {
      id: newId("node"),
      sharedSectionId: id,
      ...(suffix === undefined ? {} : { anchorSuffix: suffix }),
    },
  };
}
