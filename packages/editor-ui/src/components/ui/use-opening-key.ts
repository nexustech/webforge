import { useState } from "react";

/**
 * A key for a dialog's content (#2832), new each time the dialog opens, so each opening starts
 * afresh: what a closing dialog holds stays drawn until its animation ends, and one opened again
 * before then would find the last opening's answers there. It never changes as the dialog closes, so
 * what fades out stays as it was. `about` is what the opening is about, where a dialog that's open
 * can be given another (an AI app's brief): a new one while it's open starts afresh too.
 */
export function useOpeningKey(open: boolean, about?: unknown): number {
  const [last, setLast] = useState({ open, about, key: 0 });
  if (last.open === open && (!open || Object.is(last.about, about))) return last.key;
  const next = { open, about, key: open ? last.key + 1 : last.key };
  // As it's drawn, so the content of the last opening is never drawn in this one.
  setLast(next);
  return next.key;
}
