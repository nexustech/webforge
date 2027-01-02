import { useEffect } from "react";

/**
 * A click on the label `labelId` focuses the box `id`, as a form's own controls do by themselves: for
 * a field whose box is editable text, which a `<label>` doesn't reach.
 */
export function useLabelFocus(id: string, labelId: string, disabled: boolean): void {
  useEffect(() => {
    if (disabled) return undefined;
    const label = document.getElementById(labelId);
    const focus = () => document.getElementById(id)?.focus();
    label?.addEventListener("click", focus);
    return () => label?.removeEventListener("click", focus);
  }, [id, labelId, disabled]);
}
