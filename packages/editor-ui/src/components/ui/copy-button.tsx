import { CheckIcon, ClipboardCopyIcon } from "lucide-react";
import { Button, type ButtonProps } from "./button.js";
import { RoomFor } from "./room-for.js";

/** Props of {@link CopyButton}. */
export type CopyButtonProps = Omit<ButtonProps, "children" | "asChild"> & {
  /** Whether it has just copied: its label says so, for as long as its caller keeps it true. */
  readonly copied: boolean;
  /** What it says at rest ("Copy", "Copy this app's address"). */
  readonly label: string;
  /** What it says once it has copied ("Copied"). */
  readonly copiedLabel: string;
  /** A clipboard at rest (the two sheets are Duplicate, #1753), a tick once copied: only where a Copy button has had one. */
  readonly icon?: boolean;
};

/**
 * A button that copies and says so (#2692): as wide as the longer of its two labels, whichever it
 * shows, so pressing it moves nothing beside it, nor itself from under the pointer. Its name is its
 * `aria-label` at rest, else its label; once copied, it's `copiedLabel`, what it shows (WCAG
 * 2.5.3). The caller keeps whether it has copied, and for how long.
 */
export function CopyButton({
  copied,
  label,
  copiedLabel,
  icon = false,
  "aria-label": name,
  ...props
}: CopyButtonProps) {
  const Icon = copied ? CheckIcon : ClipboardCopyIcon;
  return (
    <Button {...props} aria-label={copied ? undefined : name}>
      {icon ? <Icon aria-hidden /> : null}
      {/* Centred in its room, as a button's label is in the button. */}
      <RoomFor room={copied ? label : copiedLabel} className="text-center">
        {copied ? copiedLabel : label}
      </RoomFor>
    </Button>
  );
}
