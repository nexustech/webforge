import { describe, expect, it, vi } from "vitest";
import { appEvents } from "../shared/ipc/app.js";
import { projectEvents } from "../shared/ipc/project.js";
import { type EventWindow, sendEvent } from "./send-event.js";

/** A window that records what it's sent. */
const window = () => {
  const send = vi.fn();
  const target: EventWindow = { webContents: { send } };
  return { target, send };
};

describe("sendEvent (#1986)", () => {
  it("sends the event's channel with its arguments", () => {
    const { target, send } = window();

    sendEvent(target, appEvents.flushRequest, 7, true);
    sendEvent(target, projectEvents.chosen);

    expect(send.mock.calls).toEqual([["app:flush", 7, true], ["project:chosen"]]);
  });

  it("does nothing without a window, as one that has closed can't hear it", () => {
    expect(() => sendEvent(undefined, appEvents.flushRequest, 1, true)).not.toThrow();
    expect(() => sendEvent(null, appEvents.flushRequest, 1, true)).not.toThrow();
  });

  it("types the arguments by the event's schema: a wrong tuple fails to compile", () => {
    const { target } = window();
    // @ts-expect-error: app:flush takes a request id and a yes or no.
    sendEvent(target, appEvents.flushRequest, 7, "draw");
    // @ts-expect-error: app:flush takes a request id.
    sendEvent(target, appEvents.flushRequest);
    // @ts-expect-error: project:chosen takes nothing.
    sendEvent(target, projectEvents.chosen, 1);
  });
});
