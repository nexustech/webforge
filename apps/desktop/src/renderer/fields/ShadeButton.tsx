import { Button, Swatch } from "@webforge/editor-ui";
import type { ReactNode } from "react";

/**
 * A colour field's offer of a shade that reads (#1174): the shade's swatch and what choosing it
 * does. The field's label describes it, so a screen reader hears which colour's shade it is when
 * several fields offer one in the same words. The colour and theme colour fields share it (#2140).
 */
export function ShadeButton({
  hex,
  labelId,
  onClick,
  children,
}: {
  /** The shade, as `#rrggbb`. */
  readonly hex: string;
  /** The id of the field's label. */
  readonly labelId: string;
  readonly onClick: () => void;
  /** What choosing it does, already translated: "Use a darker shade". */
  readonly children: ReactNode;
}) {
  return (
    <Button
      variant="outline"
      size="sm"
      className="self-start"
      aria-describedby={labelId}
      onClick={onClick}
    >
      <Swatch colour={hex} className="size-3.5" />
      {children}
    </Button>
  );
}
