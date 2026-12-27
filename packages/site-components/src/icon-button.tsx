import type { ComponentProps } from "react";
import { useByText } from "./box-text.js";
import { BUTTON_CLASSES } from "./typography.js";

/**
 * A round button with only an icon, straight on a section's or an element's background: a
 * Carousel's arrows, an Announcement bar's Close. Its icon is in the page's text colour, or in that
 * of the text around it where it has another (#2974); hovered, it's filled with a page surface, so
 * the icon is in the page's again.
 */
export function IconButton({
  size = "medium",
  before = "",
  className = "",
  ...rest
}: Omit<ComponentProps<"button">, "type"> & {
  readonly size?: "medium" | "small";
  /** A class that comes first: what a part inside it is drawn by (`group/dot`). */
  readonly before?: string;
}) {
  const restColour = useByText(({ colour }) =>
    colour === "page" ? "" : "[--btn-rest-fg:currentColor]",
  );
  const classes = [
    before,
    size === "small" ? BUTTON_CLASSES.iconSmall : BUTTON_CLASSES.icon,
    className,
    restColour,
  ];
  return (
    <button type="button" className={classes.filter((each) => each !== "").join(" ")} {...rest} />
  );
}
