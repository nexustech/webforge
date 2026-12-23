import type { ReactNode } from "react";
import { cn } from "../../lib/cn.js";

/**
 * What it shows, in one cell as wide and tall as the larger of that and `room` (#1945, #2692): text
 * that swaps for another keeps its box, so nothing beside it moves, and nothing under the pointer.
 * The room is a hidden `::before` of the other text, out of the DOM's text: it isn't read, and it
 * isn't in a test's `textContent` or `getByText`. A `span` by default, for inside a button; a `div`
 * for blocks.
 */
export function RoomFor({
  room,
  as: Tag = "span",
  className,
  children,
}: {
  /** The text to keep room for: the one that isn't shown. */
  readonly room: string;
  readonly as?: "span" | "div";
  readonly className?: string;
  readonly children: ReactNode;
}) {
  return (
    <Tag
      data-room={room}
      className={cn(
        "grid before:invisible before:[grid-area:1/1] before:content-[attr(data-room)]",
        className,
      )}
    >
      <Tag className="[grid-area:1/1]">{children}</Tag>
    </Tag>
  );
}
