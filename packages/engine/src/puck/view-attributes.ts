import { type RefObject, useCallback, useSyncExternalStore } from "react";
import type { ViewOptions } from "../canvas-engine.js";

/**
 * The attribute on the canvas document's root for each View option that is on (UX-7): the view
 * options' styles key on them, and the canvas chrome reads them (SP-2's size on the name chip).
 */
export const OPTION_ATTRIBUTES: Readonly<Record<keyof ViewOptions, string>> = {
  outlines: "data-wf-view-outlines",
  spacingOnHover: "data-wf-view-spacing",
  elementNames: "data-wf-view-names",
  extraBottomSpace: "data-wf-view-extra-space",
  advanced: "data-wf-view-advanced",
};

/**
 * Whether the View `option` is on in the canvas document that holds `ref`'s element, kept current
 * as the app changes it: a control the canvas draws reads it as it is drawn (#1830).
 */
export function useViewOption(ref: RefObject<Element | null>, option: keyof ViewOptions): boolean {
  const attribute = OPTION_ATTRIBUTES[option];
  const subscribe = useCallback(
    (changed: () => void) => {
      const root = ref.current?.ownerDocument.documentElement;
      const view = root?.ownerDocument.defaultView;
      if (root === undefined || view === null || view === undefined) return () => undefined;
      const observer = new view.MutationObserver(changed);
      observer.observe(root, { attributes: true, attributeFilter: [attribute] });
      return () => observer.disconnect();
    },
    [ref, attribute],
  );
  return useSyncExternalStore(
    subscribe,
    () => ref.current?.ownerDocument.documentElement.hasAttribute(attribute) ?? false,
  );
}
