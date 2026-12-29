import { Button } from "@webforge/editor-ui";
import { type ComponentProps, type ReactNode, useId } from "react";

/** Props of {@link OnTag}: a button's own, which a menu's trigger gives it too. */
export type OnTagProps = Omit<ComponentProps<typeof Button>, "variant" | "size" | "tooltip"> & {
  /** What it's a mark of, as its name: "Advanced". Said by a status around it as it appears. */
  readonly name: string;
  /** What being on means: its tooltip, and its description for a screen reader. */
  readonly description: string;
  readonly icon: ReactNode;
};

/**
 * A mark in the title bar's second row that something is on (#1438, #1749): the phone preview,
 * Advanced mode. An icon button, filled so it reads as "on", not as one more button in the row, and
 * named in words.
 *
 * The caller says what a screen reader hears as it turns on or off, in a status around it or
 * beside it.
 */
export function OnTag({ name, description, icon, children, ...props }: OnTagProps) {
  const id = useId();
  return (
    <div className="flex shrink-0 rounded-sm bg-accent">
      <span id={id} hidden>
        {description}
      </span>
      <Button
        {...props}
        variant="ghost"
        // An icon button's size, the least a target may be (L4).
        size="icon"
        // The tag's own text colour, and a hover that stays on its fill.
        className="relative text-accent-foreground hover:bg-accent-foreground/10"
        tooltip={description}
        aria-describedby={id}
      >
        {icon}
        {/* Its name in the text, not an aria-label: a status reads out its words. */}
        <span className="sr-only">{name}</span>
        {children}
      </Button>
    </div>
  );
}
