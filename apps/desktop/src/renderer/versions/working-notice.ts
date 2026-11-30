import { toast } from "@webforge/editor-ui";

/**
 * Says something is under way, in a progress notice, until the returned function is called; with
 * `after`, only once it has gone on that long (#1745), so quicker work shows nothing flash past.
 */
export function workingNotice(
  message: string,
  { after }: { readonly after?: number } = {},
): () => void {
  let id: string | number | undefined;
  const show = () => {
    id = toast.loading(message);
  };
  const timer = after === undefined ? undefined : setTimeout(show, after);
  if (timer === undefined) show();
  return () => {
    clearTimeout(timer);
    if (id !== undefined) toast.dismiss(id);
  };
}
