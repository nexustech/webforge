import { Button, Swatch } from "@webforge/editor-ui";
import { type ReactNode, useId } from "react";

/**
 * A colour field's offer of a shade that reads (#1174): the shade's swatch and what choosing it
 * does. Its name is what it does, then the field's label ("Use a darker shade Brand"), so the
 * Theme panel's several offers in the same words are told apart by name (UI rules §8.3). The
 * colour and theme colour fields share it (#2140).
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
  const textId = useId();
  return (
    <Button
      variant="outline"
      size="sm"
      className="self-start"
      aria-labelledby={`${textId} ${labelId}`}
      onClick={onClick}
    >
      <Swatch colour={hex} className="size-3.5" />
      <span id={textId}>{children}</span>
    </Button>
  );
}
