import { toast, useOpeningKey } from "@webforge/editor-ui";
import { useLayoutEffect, useRef, useState } from "react";

/**
 * A dialog that stays open until what it saves to has answered (#3162), so nothing typed is lost
 * when that fails: Save Version, a version's Rename. `save` hands back the promise the form waits
 * on (`FormSaveReturn`): `work` answers why it failed, already translated, or nothing once done.
 *
 * Done, the dialog closes; failed, `refused` says why beside its buttons. The person can cancel
 * meanwhile, and open it again: the answer then belongs to an opening that has gone, so it closes
 * and marks nothing, and a failure is said in a notice.
 */
export function useSavedByMain(open: boolean, close: () => void) {
  const opening = useOpeningKey(open);
  // The opening shown now, or none, for an answer that comes after a render.
  const shown = useRef<number | undefined>(undefined);
  useLayoutEffect(() => {
    shown.current = open ? opening : undefined;
  }, [open, opening]);
  const [refused, setRefused] = useState<{ readonly message: string; readonly opening: number }>();
  const save = async (work: () => Promise<string | undefined>): Promise<void> => {
    const message = await work();
    if (shown.current !== opening) {
      if (message !== undefined) toast.error(message);
      return;
    }
    if (message === undefined) close();
    else setRefused({ message, opening });
  };
  // Another opening starts with nothing said.
  return { save, refused: refused?.opening === opening ? refused : undefined };
}
