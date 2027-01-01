import type { ThemeTokens } from "@webforge/model";
import { useEffect, useState } from "react";
import type { CanvasApi } from "../../../shared/ipc/canvas.js";
import { reportFailure } from "../../log.js";
import type { ClassCatalogue } from "./class-match.js";

/** How many themes' catalogues are kept: the site's, and the few before a change. */
const KEPT = 4;

/** The catalogues asked for, by theme, most recently asked last. */
const catalogues = new Map<string, Promise<ClassCatalogue | undefined>>();

/**
 * Every class a site with `theme` supports (#276), asked of the canvas CSS worker once per theme:
 * Tailwind's, daisyUI's and the theme's colours. Undefined when it can't be listed.
 */
function classCatalogue(
  canvas: () => CanvasApi,
  theme: ThemeTokens,
): Promise<ClassCatalogue | undefined> {
  const key = JSON.stringify(theme);
  const kept = catalogues.get(key);
  if (kept !== undefined) {
    catalogues.delete(key);
    catalogues.set(key, kept);
    return kept;
  }
  const asked = Promise.resolve()
    .then(() => canvas().classCatalogue(theme))
    .then((result) =>
      result.status === "loaded"
        ? { classes: result.classes, variants: result.variants, variables: result.variables }
        : undefined,
    )
    .catch((error: unknown) => {
      // said: editPanel.classes.browse.failed
      reportFailure("classes.catalogue", error);
      return undefined;
    })
    .then((catalogue) => {
      // Not kept when it failed (a cold start that timed out): the next field asks again.
      if (catalogue === undefined && catalogues.get(key) === asked) catalogues.delete(key);
      return catalogue;
    });
  catalogues.set(key, asked);
  for (const old of [...catalogues.keys()].slice(0, Math.max(0, catalogues.size - KEPT))) {
    catalogues.delete(old);
  }
  return asked;
}

/** The site's classes, as {@link useClassCatalogue} has them. */
export type ClassList = {
  /** Undefined until it's come, or if it can't be listed: anything can still be typed. */
  readonly catalogue: ClassCatalogue | undefined;
  /** Whether it couldn't be listed (#3162), with none from before to go by. */
  readonly failed: boolean;
  /** Asks for it again. */
  readonly readAgain: () => void;
};

/** The catalogue for `theme`, once it's come, or whether it couldn't be listed. */
export function useClassCatalogue(canvas: () => CanvasApi, theme: ThemeTokens): ClassList {
  const [shown, setShown] = useState<ClassCatalogue>();
  const [failed, setFailed] = useState(false);
  // Counts what's been asked again: a new one runs the effect once more.
  const [tries, setTries] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `tries` asks again.
  useEffect(() => {
    let live = true;
    void classCatalogue(canvas, theme).then((catalogue) => {
      if (!live) return;
      if (catalogue !== undefined) setShown(catalogue);
      setFailed(catalogue === undefined);
    });
    return () => {
      live = false;
    };
  }, [canvas, theme, tries]);
  // Another theme's catalogue is still close: its classes are the same but the colours.
  return {
    catalogue: shown,
    failed: failed && shown === undefined,
    readAgain: () => {
      setFailed(false);
      setTries((count) => count + 1);
    },
  };
}
