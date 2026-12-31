import { sameJson } from "@webforge/model";
import { useRef } from "react";
import type { AssistantStatus } from "../../shared/ipc/assistant.js";
import { callMain } from "../call-main.js";
import { useOpeningState } from "../shell/command-dialog.js";

/** What {@link useStatusCall} works with. */
export type StatusCallOptions = {
  /** The opening of the dialog the control is in, `null` while it's closed (`useOpeningState`). */
  readonly opened: object | null;
  /**
   * What a failure is about, as JSON, such as whether the assistant is on and where requests go:
   * once it's no longer as it was when asked, the failure goes, for good. Left out for one that
   * stands until it's asked again.
   */
  readonly about?: unknown;
  /** Keeps the status main answers: every one, as main made that change. */
  readonly onStatus: (status: AssistantStatus) => void;
  /** Where the call was, for the log ({@link callMain}). */
  readonly context: string;
};

/** The control's last ask, in this opening, while there's something to say of it. */
type Asked = { readonly state: "asking" } | { readonly state: "failed"; readonly about: unknown };

/**
 * One control of the assistant's that asks main for a change main answers with its status (#2754):
 * Turn On, Turn Off, the limit, where requests go, the model. `failed` is whether the last ask
 * failed, for the control to say beside itself; `asking` is whether it's still on its way. Both are
 * kept in the opening it was asked in, so an answer after a close says nothing in the next
 * (#2528), and only the latest ask's answer counts.
 */
export function useStatusCall({ opened, about = null, onStatus, context }: StatusCallOptions) {
  const [asked, setAsked] = useOpeningState<Asked | undefined>(opened);
  /** Counts the asks, so only the latest one's answer is said. */
  const asks = useRef(0);
  const passed = asked?.state === "failed" && !sameJson(asked.about, about);
  // Let go as it's drawn, not only hidden: what it was about may come back.
  if (passed && opened !== null) setAsked(undefined);

  /** Runs `call`: whether main made the change, and whether this is the failure to say. */
  const ask = async (call: () => Promise<AssistantStatus>) => {
    const mine = ++asks.current;
    // Cleared as it's asked again, so a second failure is said, and read out, again.
    setAsked({ state: "asking" });
    // said: useStatusCall() gives its caller the failure to say.
    const answered = await callMain(call, { context });
    if (answered !== undefined) onStatus(answered);
    const changed = answered !== undefined;
    const latest = mine === asks.current;
    if (latest) setAsked(changed ? undefined : { state: "failed", about });
    return { changed, failed: latest && !changed };
  };
  /** Says nothing more of what was asked, its answer still to come included. */
  const forget = () => {
    asks.current++;
    setAsked(undefined);
  };
  return {
    ask,
    forget,
    asking: asked?.state === "asking",
    failed: asked?.state === "failed" && !passed,
  };
}
