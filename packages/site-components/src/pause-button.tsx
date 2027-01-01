import { IconButton } from "./icon-button.js";
import { StrokeIcon } from "./stroke-icon.js";

const PAUSE_ICON = "M8 5v14M16 5v14";
const PLAY_ICON = "M7 4v16l13-8z";

/**
 * Which icon shows while the thing it stops is playing, and which while it's stopped, by the
 * Tailwind group on that thing (`group/carousel`), whose `data-playing` its script sets. Written in
 * full, a line a group: the site's stylesheet has only the class names it can read.
 */
const ICON_CLASSES = {
  carousel: {
    playing: "hidden group-data-[playing]/carousel:inline",
    stopped: "group-data-[playing]/carousel:hidden",
  },
  strip: {
    playing: "hidden group-data-[playing]/strip:inline",
    stopped: "group-data-[playing]/strip:hidden",
  },
} as const;

/**
 * The button that stops something on a site that moves by itself, and starts it again (WCAG 2.2.2):
 * a Carousel's slides (#1646), a moving strip (#2093). It draws both icons and has both labels; the script that moves the
 * thing finds the button by `attribute`, sets `data-playing` on the group and puts the label that
 * fits (`data-label-stop` or `data-label-start`) in its `aria-label`.
 */
export function PauseButton({
  group,
  attribute,
  stopLabel,
  startLabel,
}: {
  readonly group: keyof typeof ICON_CLASSES;
  /** What its script finds it by, such as `data-wf-carousel-play`. */
  readonly attribute: `data-wf-${string}`;
  /** What it says while playing, in the site's language: "Stop the slides". */
  readonly stopLabel: string;
  /** What it says while stopped: "Play the slides". */
  readonly startLabel: string;
}) {
  const classes = ICON_CLASSES[group];
  return (
    <IconButton
      size="small"
      {...{ [attribute]: "" }}
      data-label-stop={stopLabel}
      data-label-start={startLabel}
      aria-label={stopLabel}
    >
      <span className={classes.playing}>
        <StrokeIcon path={PAUSE_ICON} />
      </span>
      <span className={classes.stopped}>
        <StrokeIcon path={PLAY_ICON} />
      </span>
    </IconButton>
  );
}
