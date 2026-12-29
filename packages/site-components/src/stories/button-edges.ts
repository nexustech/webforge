import { type ButtonFill, edgeName, type Ground, MAIN_FILL, textOnVariable } from "@webforge/model";
import { DEVICE_RANGE } from "../responsive-classes.js";

// The classes a filled button's edge is drawn with (#3015), which no source file writes out: a
// theme's stylesheet in the site Storybook is told of them, and a test holds them to what's drawn.

/** The theme's colours a filled button can be on, or over a picture. */
const PLAIN_GROUNDS = [
  ...["primary", "secondary", "accent", "neutral"],
  ...["info", "success", "warning", "error", "base-100"],
];

const FILLS: readonly ButtonFill[] = [MAIN_FILL, { on: "primary" }, { on: "secondary" }];

/** The names of the edges on the theme's own colours and on `grounds`, for each fill. */
export const edgeNamesOn = (grounds: readonly Ground[]): readonly string[] =>
  [...PLAIN_GROUNDS.map((on) => ({ on })), ...grounds].flatMap((ground) =>
    FILLS.flatMap((fill) => edgeName(fill, ground) ?? []),
  );

/** An `@source inline`'s pattern for the edge called `name`: per device on the theme's own colours. */
export function edgeClasses(name: string): string {
  const isPlain = PLAIN_GROUNDS.some((ground) => name.endsWith(`--at--${ground}`));
  const devices = isPlain ? Object.values(DEVICE_RANGE).join(",") : "";
  return `{${devices},wf-round-hovered:,hover:}[--wf-edge:var(${textOnVariable(name)})]`;
}
