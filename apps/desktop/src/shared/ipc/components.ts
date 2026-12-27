import { COMPONENT_SOURCE_MAX, componentDescriptorSchema } from "@webforge/model";
import { z } from "zod";
import { VIEW_ANSWER_MAX, VIEW_FAILURES } from "../component-view-protocol.js";
import type { DomainApi } from "../ipc-api.js";
import type { IpcEvent } from "../ipc-event.js";
import { sessionIdSchema, siteFailure } from "./project.js";

/** What a draw needs of one of the site's own components: nothing that says which it is. */
const drawnComponentSchema = z.strictObject({
  source: z.string().max(COMPONENT_SOURCE_MAX),
  contract: z.int().positive(),
  descriptor: componentDescriptorSchema,
});

/** See {@link drawnComponentSchema}. */
export type DrawnComponent = z.infer<typeof drawnComponentSchema>;

const drawResultSchema = z.discriminatedUnion("status", [
  /** Its HTML, as its code wrote it: whoever shows it cleans it first (ADR 0028 point 7). */
  z.strictObject({ status: z.literal("drawn"), html: z.string().max(VIEW_ANSWER_MAX) }),
  /** Its code isn't trusted on this computer, so none of it was compiled or run. */
  z.strictObject({ status: z.literal("untrusted") }),
  siteFailure(
    // It was written for a newer Webforge.
    "newer",
    // What its source says of itself isn't what the site keeps of it, or isn't allowed.
    "definition",
    // Its source was refused.
    "compile",
    ...VIEW_FAILURES,
    // Its view was ended for something that isn't known to be its doing, or its source ran out of
    // time or memory for the first time, as on a slow computer: worth asking again.
    "stopped",
    // It hung, crashed or broke a view that has held no other, or filled its memory, or its source
    // ran out of time or memory twice as it compiled: it isn't drawn again until its source changes,
    // its site closes, or an export or a publish gives it one more try.
    "failing",
    // The compiler or the view couldn't start: worth asking again a minute later.
    "start",
    // The site or the window closed first.
    "closed",
    "unknown",
  ),
]);

/** See {@link drawResultSchema}. */
export type DrawResult = z.infer<typeof drawResultSchema>;

/** Why a component has no drawing. */
export type DrawFailure = Extract<DrawResult, { status: "failed" }>["reason"];

/** IPC channels of the `components` domain (`components:*`, 6.23). Each one's arguments are checked. */
export const componentsChannels = {
  /**
   * Draws one of the open site's own components with a placed element's values, in the hidden view
   * (ADR 0028), if its code is trusted on this computer.
   */
  draw: {
    channel: "components:draw",
    request: z.tuple([sessionIdSchema, drawnComponentSchema, z.record(z.string(), z.unknown())]),
    response: drawResultSchema,
  },
} as const;

/** Messages the main process sends to the renderer in the `components` domain. */
export const componentsEvents = {
  /**
   * Some of what was answered before no longer holds: another component broke the view it was drawn
   * in, or one said to be `failing` no longer is.
   */
  spoiled: { channel: "components:spoiled", args: z.tuple([]) },
} as const satisfies Record<string, IpcEvent>;

/** `window.webforge.components`: draws the site's own components (6.23). One method for each of its calls (#1987). */
export type ComponentsApi = DomainApi<
  typeof componentsChannels,
  {
    /** Calls `listener` each time some of what was answered no longer holds. Returns a stop function. */
    readonly onSpoiled: (listener: () => void) => () => void;
  }
>;
