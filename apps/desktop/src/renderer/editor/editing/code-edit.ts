import type { PageId } from "@webforge/model";
import type { EditorSession } from "../editor-session.js";
import { type FieldTarget, fieldTarget } from "../field-target.js";

/** A code field of an element on a page, as the canvas shows the element. */
export type CodePlace = { readonly pageId: PageId; readonly nodeId: string; readonly name: string };

/** What the larger editor (#1223) is told of the code it opens. */
export type CodeAbout = {
  /** The element's name and the field's: "Custom Code", "HTML". */
  readonly item: string;
  readonly field: string;
  /** The anchors a link in it can go to, where they aren't all of the site's. */
  readonly anchors: (() => readonly string[]) | undefined;
};

/** What changing code needs of the session. */
type CodeSession = Pick<EditorSession, "history" | "ui" | "library" | "edit" | "codeWritten">;

/** The element at `place`, if it's still there with a code field of that name. */
function at(session: CodeSession, { pageId, nodeId, name }: CodePlace): FieldTarget | undefined {
  const live = fieldTarget(session.history.document.getState(), session.library, pageId, nodeId);
  return live?.component.fields[name]?.kind === "code" ? live : undefined;
}

/** The code `live` has in its field `name`. */
const codeIn = (live: FieldTarget, name: string): string => {
  const stored = live.storedOr(name, live.node.props[name]);
  return typeof stored === "string" ? stored : "";
};

/** The code at `place` now, or undefined once its element has gone. */
export function codeAt(session: CodeSession, place: CodePlace): string | undefined {
  const live = at(session, place);
  return live === undefined ? undefined : codeIn(live, place.name);
}

/**
 * Sets the code at `place` to what the owner wrote there (#1223), one undo step, "Changed Custom Code
 * HTML", or with `coalesceKey` the same step as the typing just before. It's theirs (#649). `false`
 * once the element has gone.
 */
export function writeCode(
  session: CodeSession,
  place: CodePlace,
  code: string,
  coalesceKey?: string,
): boolean {
  const live = at(session, place);
  const field = live?.component.fields[place.name];
  if (live === undefined || field === undefined) return false;
  const before = codeIn(live, place.name);
  if (code === before) return true;
  session.edit(
    "props",
    live.labelOf(place.name, field, "desktop"),
    live.recipe(place.name, () => code),
    {
      selectionAfter: {
        pageId: place.pageId,
        viewport: session.ui.getState().viewport,
        nodeId: place.nodeId,
      },
      ...(coalesceKey === undefined ? {} : { coalesceKey }),
    },
  );
  session.codeWritten(before, code);
  return true;
}

/**
 * Calls `show` with the code at `place` as it is now, then each time the site changes it, at once.
 * Returns how to stop.
 */
export function followCode(
  session: CodeSession,
  place: CodePlace,
  show: (code: string) => void,
): () => void {
  const tell = () => {
    const code = codeAt(session, place);
    if (code !== undefined) show(code);
  };
  tell();
  return session.history.document.subscribe(tell);
}
