import type { ReactNode } from "react";
import { useFaded } from "./box-text.js";
import { LucideIcon } from "./icons.js";
import { useMark } from "./typography.js";

// What a testimonial and a Quote draw alike (#1533).

/** The words of a quote drawn large: a testimonial's in two of its layouts, and a Quote's. */
export const LARGE_QUOTE_CLASSES = "font-heading text-2xl leading-snug italic";

/**
 * A large quotation mark, in the main colour where that can be read. `inBox` is for one in a box its
 * component fills with a surface of the page, whatever is round the box; `className` places it.
 */
export function QuoteMark({
  inBox = false,
  className,
}: {
  readonly inBox?: boolean;
  readonly className?: string;
}) {
  const classes = `size-8 ${useMark(inBox).icon}`;
  return (
    <LucideIcon
      name="quote"
      className={className === undefined ? classes : `${classes} ${className}`}
    />
  );
}

/** Who said it, over a fainter line about them or where it's from; neither while it's `undefined`. */
export function QuotedBy({ name, line }: { readonly name: ReactNode; readonly line: ReactNode }) {
  const faded = useFaded();
  return (
    <>
      {name === undefined ? null : <span className="block font-semibold">{name}</span>}
      {line === undefined ? null : <span className={faded("block text-sm")}>{line}</span>}
    </>
  );
}
