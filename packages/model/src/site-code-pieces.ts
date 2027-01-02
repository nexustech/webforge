import { componentName, type StoredComponent } from "./components.js";
import { isNodeDoc, type NodeDoc } from "./documents.js";
import type { SiteDoc } from "./site-doc.js";
import { type ElementPlace, eachElement } from "./site-elements.js";

/** The languages a site's own code is written in. */
export type CodeLanguage = "html" | "css" | "javascript";

/**
 * The kinds of element with HTML, CSS and script of their own, exported as they are, by type, with
 * the field it's in: Custom Code's `code` (2.11). Named here, as `model` can't read the catalogue,
 * and as the trust gate runs in main's start-up, which doesn't load it; a test in
 * `site-components` checks it against the components that declare `ownCode` (#1995).
 */
export const OWN_CODE_FIELDS: Readonly<Record<string, string>> = { CustomCode: "code" };

/**
 * The code `node` holds of its own, and the field it's in, by {@link OWN_CODE_FIELDS}: none for
 * another kind, or a value that isn't text.
 */
export function ownCodeIn(
  node: NodeDoc,
): { readonly field: string; readonly code: string } | undefined {
  const field = Object.hasOwn(OWN_CODE_FIELDS, node.type) ? OWN_CODE_FIELDS[node.type] : undefined;
  const code =
    field === undefined || !Object.hasOwn(node.props, field) ? undefined : node.props[field];
  return field === undefined || typeof code !== "string" ? undefined : { field, code };
}

/**
 * The parts of Settings' Custom Code the owner confirms (#649, S1): the three that run for the
 * site's visitors, and its CSS while it can load something or put text on its pages (#975).
 */
export type CodePart = "head" | "bodyEnd" | "js" | "css";

/** Those parts, in the order the prompt lists them. */
export const CODE_PARTS: readonly CodePart[] = ["head", "bodyEnd", "js", "css"];

/**
 * What lets CSS load a file or put text on a page (#975): an address; `url()`, `image-set()` or
 * `src()`; `@import`; a `content` property; or an escape, which can write any of them. A comment
 * holding one counts too: it costs a question, never a file let through.
 */
const CSS_REACHES = /\\|\/\/|url\(|image-set\(|src\(|@import|(?<![\w-])content\s*:/i;

/**
 * What else puts text on a page: `@counter-style`, and a quoted string in a property that prints
 * it, such as a list's markers (`list-style-type: "Call 0800 000 000: "`), a counter style's
 * `symbols`, `prefix` or `suffix`, `text-overflow`'s ellipsis, `quotes` or `hyphenate-character`.
 * `list-style: disc` has no string, and isn't asked about. A value is read only to its next `:`, so
 * each character is read about once.
 */
const CSS_PRINTS =
  /@counter-style|(?<![\w-])(?:list-style(?:-type)?|symbols|prefix|suffix|text-overflow|quotes|hyphenate-character)\s*:[^;}:]*["']/i;

/** CSS's comments, which separate what's either side of them as a space does. */
const CSS_COMMENTS = /\/\*[\s\S]*?(?:\*\/|$)/g;

/**
 * Whether the site's CSS `css` needs its owner's yes, like its scripts (#975, S1): it can load
 * files, from another website too, or change the text its pages show (a phone number, bank
 * details). CSS that only changes how the site looks never does. It's read as written, and with
 * its comments as spaces, so a comment between a property's name and its colon can't hide it.
 */
export function cssNeedsTrust(css: string): boolean {
  const reaches = (text: string) => CSS_REACHES.test(text) || CSS_PRINTS.test(text);
  return reaches(css) || reaches(css.replace(CSS_COMMENTS, " "));
}

/** Whether `text`, as part `part`, is code the owner confirms: none when it's blank. */
const confirmed = (part: CodePart, text: string) =>
  text.trim() !== "" && (part !== "css" || cssNeedsTrust(text));

/**
 * A piece of the site's own code that runs for its visitors, or lets other code in (#649, S1):
 * a part of Settings' Custom Code, a Custom Code element, one of the site's own components, whose
 * code runs only on this computer to draw it, or the addresses Settings allow. Its `text` is what the owner confirms, and what a build keeps or leaves out.
 */
export type SiteCodePiece =
  | { readonly kind: "code"; readonly part: CodePart; readonly text: string }
  | {
      readonly kind: "element";
      readonly on: ElementPlace;
      readonly nodeId: string;
      readonly text: string;
    }
  | {
      /** One of the site's own components the export draws (C5), by its first element. */
      readonly kind: "component";
      /** Its name, cleaned: empty when nothing in it can be seen. */
      readonly name: string;
      readonly place: StoredComponent["descriptor"]["place"];
      readonly on: ElementPlace;
      readonly nodeId: string;
      readonly text: string;
    }
  | { readonly kind: "allowList"; readonly text: string };

/**
 * What trusted code is trusted as (#2165): `site`, code that goes into the website as it is
 * (Settings' parts and addresses, a Custom Code element), or `component`, the source of one of the
 * site's own components, which runs only in a sealed view on this computer. The same text can be
 * both, and a yes to one is never a yes to the other.
 */
export type CodeKind = "site" | "component";

/** Whether `text`, as `kind`, is code the owner trusts, or a build keeps. */
export type KeepsCode = (text: string, kind: CodeKind) => boolean;

/** What `piece` is trusted as. */
export const codeKindOf = (piece: Pick<SiteCodePiece, "kind">): CodeKind =>
  piece.kind === "component" ? "component" : "site";

/** The addresses Settings' Custom Code allows, as one piece's text: one per line. */
export const allowListText = (urls: readonly string[]): string => urls.join("\n");

/**
 * Each piece of `site`'s code that isn't blank: Settings' Head, End of page, Script and CSS (when
 * {@link cssNeedsTrust}), then each Custom Code element the export draws (none hidden in Layers)
 * and each of the site's own components it draws, once, then the allowed addresses.
 */
export function siteCodePieces(site: SiteDoc): SiteCodePiece[] {
  const pieces: SiteCodePiece[] = [];
  for (const part of CODE_PARTS) {
    const text = site.code[part];
    if (confirmed(part, text)) pieces.push({ kind: "code", part, text });
  }
  const drawn = new Set<string>();
  const components = new Map(
    Object.values(site.components).map((component) => [component.type as string, component]),
  );
  eachElement(
    site,
    (node, on) => {
      const own = components.get(node.type);
      if (own !== undefined && !drawn.has(node.type) && own.source.trim() !== "") {
        drawn.add(node.type);
        const name = componentName(own.descriptor);
        const { place } = own.descriptor;
        pieces.push({
          kind: "component",
          name,
          place,
          on,
          nodeId: node.props.id,
          text: own.source,
        });
      }
      const text = ownCodeIn(node)?.code;
      if (text !== undefined && text.trim() !== "") {
        pieces.push({ kind: "element", on, nodeId: node.props.id, text });
      }
    },
    { skipHidden: true },
  );
  const allowed = site.settings.allowedExternalUrls;
  if (allowed.length > 0) pieces.push({ kind: "allowList", text: allowListText(allowed) });
  return pieces;
}

/**
 * `site` with the code `keeps` doesn't keep blanked, as a build that leaves it out draws it:
 * Settings' parts (its CSS when {@link cssNeedsTrust}) and Custom Code elements, in shared sections
 * and collections' designs too (#936), and the source of each of the site's own components (C1),
 * whatever its `kept` says, which is a label and never trust (ADR 0028 point 2): its descriptor
 * stays, so the list of components is the same. The allowed addresses stay; Site Check applies
 * them only once confirmed.
 */
export function withKeptCode(site: SiteDoc, keeps: KeepsCode): SiteDoc {
  /** Blank code is kept whatever `keeps` says: there's nothing in it to leave out. */
  const part = (text: string, kind: CodeKind = "site") =>
    text.trim() !== "" && !keeps(text, kind) ? "" : text;
  /** CSS that changes only how the site looks isn't asked about, and stays (#975). */
  const css = (text: string) => (cssNeedsTrust(text) ? part(text) : text);
  // Every array's items, one by one, not only child lists (`node-tree.ts`): this blanks code, so
  // it must miss none, even in an array the schema would refuse (#1991).
  const nodes = (list: readonly NodeDoc[]): NodeDoc[] =>
    list.map((node) => {
      const props: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(node.props)) {
        props[key] = Array.isArray(value)
          ? value.map((item) => (isNodeDoc(item) ? (nodes([item])[0] ?? item) : item))
          : value;
      }
      const own = ownCodeIn(node);
      if (own !== undefined) props[own.field] = part(own.code);
      return { ...node, props: props as NodeDoc["props"] };
    });
  return {
    ...site,
    code: {
      ...site.code,
      css: css(site.code.css),
      js: part(site.code.js),
      head: part(site.code.head),
      bodyEnd: part(site.code.bodyEnd),
    },
    layout: {
      ...site.layout,
      header: nodes(site.layout.header),
      footer: nodes(site.layout.footer),
    },
    pages: Object.fromEntries(
      Object.entries(site.pages).map(([id, page]) => [
        id,
        { ...page, doc: { ...page.doc, content: nodes(page.doc.content) } },
      ]),
    ) as SiteDoc["pages"],
    sharedSections: Object.fromEntries(
      Object.entries(site.sharedSections).map(([id, entry]) => [
        id,
        { ...entry, section: nodes([entry.section])[0] ?? entry.section },
      ]),
    ) as SiteDoc["sharedSections"],
    collections: Object.fromEntries(
      Object.entries(site.collections).map(([id, collection]) => [
        id,
        {
          ...collection,
          design: {
            before: nodes(collection.design.before),
            after: nodes(collection.design.after),
          },
        },
      ]),
    ) as SiteDoc["collections"],
    components: Object.fromEntries(
      Object.entries(site.components).map(([id, component]) => [
        id,
        { ...component, source: part(component.source, "component") },
      ]),
    ) as SiteDoc["components"],
  };
}
