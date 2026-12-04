import type { ComponentProps } from "react";
import { Group, Panel, Separator } from "react-resizable-panels";

export type {
  GroupImperativeHandle as ResizablePanelGroupHandle,
  Layout as ResizableLayout,
  PanelImperativeHandle as ResizablePanelHandle,
} from "react-resizable-panels";

import { cn } from "../../lib/cn.js";

/** A row or column of resizable panels (UI1 panel columns and drawers). */
export function ResizablePanelGroup(props: ComponentProps<typeof Group>) {
  // The library lays the group out itself (inline flex, size and direction).
  return <Group data-slot="resizable-panel-group" {...props} />;
}

/** One panel of a {@link ResizablePanelGroup}. */
export function ResizablePanel(props: ComponentProps<typeof Panel>) {
  return <Panel data-slot="resizable-panel" {...props} />;
}

/**
 * The draggable splitter between two panels; also resizable with the arrow keys. Drawn as a 1 px
 * line, it takes the pointer 10 px wide, centred on the line, with a resize cursor: a 4 px area
 * with the arrow cursor missed a press on the line's middle (#1164), and 10 px is as far as the
 * library takes a mouse's press for a drag (`resizeTargetMinimumSize.fine`), so each such press is
 * on the handle.
 *
 * A press with the main button and no modifier key holds the pointer from the start, so a drag's
 * first move can't be lost to a frame beside the handle, such as the canvas's (#1918). The library
 * holds it only from that first move, and a move that lands on a frame never reaches it. The
 * pointer is let go on its release or cancel, as for any capture.
 */
export function ResizableHandle({
  className,
  onPointerDown,
  ...props
}: ComponentProps<typeof Separator>) {
  return (
    <Separator
      data-slot="resizable-handle"
      className={cn(
        "relative z-10 flex w-px cursor-col-resize items-center justify-center bg-border-strong outline-none focus-visible:focus-ring",
        "after:absolute after:inset-y-0 after:left-1/2 after:w-2.5 after:-translate-x-1/2",
        "hover:bg-ring focus-visible:bg-ring data-[separator=active]:bg-ring",
        "aria-[orientation=horizontal]:h-px aria-[orientation=horizontal]:w-full",
        "aria-[orientation=horizontal]:cursor-row-resize",
        "aria-[orientation=horizontal]:after:top-1/2 aria-[orientation=horizontal]:after:left-0",
        "aria-[orientation=horizontal]:after:h-2.5 aria-[orientation=horizontal]:after:w-full",
        "aria-[orientation=horizontal]:after:translate-x-0",
        "aria-[orientation=horizontal]:after:-translate-y-1/2",
        className,
      )}
      onPointerDown={(event) => {
        const modified = event.altKey || event.ctrlKey || event.metaKey || event.shiftKey;
        if (event.button === 0 && !modified && props.disabled !== true) {
          event.currentTarget.setPointerCapture(event.pointerId);
        }
        onPointerDown?.(event);
      }}
      {...props}
    />
  );
}
