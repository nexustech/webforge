import { optionsOf, t } from "@webforge/i18n/components";
import type { ReactNode } from "react";
import { useBox } from "./box-text.js";
import type { FieldDef } from "./schema.js";
import { useIsFirstShown } from "./section-items.js";
import { StrokeIcon } from "./stroke-icon.js";
import { RICH_TEXT_LIST_CLASSES } from "./typography.js";

/** Whether a list of {@link Disclosure}s starts with its first one open, or none (#1542). */
export const OPEN_FIRST = ["none", "first"] as const;

const ICONS = ["arrow", "plus"] as const;
/** What says that a {@link Disclosure} opens: an arrow, or a plus that becomes a minus (#1542). */
type DisclosureIcon = (typeof ICONS)[number];

/** Which side of its title a {@link Disclosure}'s icon is on (#1542). */
export const ICON_SIDES = ["after", "before"] as const;
type IconSide = (typeof ICON_SIDES)[number];

/** How a list of {@link Disclosure}s is set apart: each in a box, or divided by lines (#1606). */
export const DISCLOSURE_LOOKS = ["boxes", "lines"] as const;
export type DisclosureLook = (typeof DISCLOSURE_LOOKS)[number];

/** How a list's {@link Disclosure}s open, which it tells each of its items (#1542). */
export type Opening = {
  /** Its first item starts open, while a visitor sees it first. */
  readonly openFirst: (typeof OPEN_FIRST)[number];
  readonly icon: DisclosureIcon;
  readonly iconSide: IconSide;
};

/** How they open unless said: as they did before there was a choice. */
export const DEFAULT_OPENING: Opening = { openFirst: "none", icon: "arrow", iconSide: "after" };

/** The field for their icon. The other two name an item, so each list words its own. */
export const DISCLOSURE_ICON_FIELD = {
  kind: "select",
  label: t("field.disclosureIcon"),
  group: "style",
  options: optionsOf("field.disclosureIcon.", ICONS),
} as const satisfies FieldDef;

/**
 * The lines of a list in the look `lines` (#1606), as classes for the element whose own children
 * are its items, on the site and on the canvas, where each is in a wrapper of Puck's: one above the
 * first and one under each. In the text's own colour, faint, so they show on whatever Background
 * the section has. With `columns`, for a list in two columns from a tablet's width.
 */
export const disclosureLines = (columns = false): string =>
  `*:border-b *:border-current/20 *:first:border-t${columns ? " md:*:nth-2:border-t" : ""}`;

/** The classes of each look and side, written out whole for Tailwind: the icon's, then the texts'. */
const CLASSES = {
  boxes: {
    after: { arrow: "", plus: "end-4", title: "", content: "" },
    before: {
      arrow: " after:start-[1.4rem] after:end-auto",
      plus: "start-4",
      title: " ps-12 pe-4",
      content: " ps-12",
    },
  },
  lines: {
    after: { arrow: " after:end-2", plus: "end-0", title: " ps-0 pe-8", content: " px-0" },
    before: {
      arrow: " after:start-1 after:end-auto",
      plus: "start-0",
      title: " ps-8 pe-0",
      content: " ps-8 pe-0",
    },
  },
} as const satisfies Record<
  DisclosureLook,
  Record<IconSide, Readonly<Record<DisclosureIcon | "title" | "content", string>>>
>;

/**
 * A title that opens to show what's under it: a native `<details>`, which opens and closes with
 * its `<summary>` by keyboard and pointer, and says whether it's open to screen readers, with no
 * script. The FAQ's "Questions that open" and the Accordion draw their items with it (6.16a).
 *
 * `group` is the `<details name>` of a set of which only one is open at a time: opening one closes
 * the others with the same name, in browsers that support it; in one that doesn't, each opens on
 * its own, as without it. It must be unique on the page.
 *
 * With `openFirst` it starts open while it's the first shown of its list, for a kind that sets
 * `asksIfFirst` (#1542). On the canvas it can still be closed with the keyboard: React sets `open` again only
 * when another item becomes the first.
 */
export function Disclosure({
  className,
  title,
  group,
  opening: { openFirst, icon, iconSide },
  look = "boxes",
  children,
}: {
  /** Its own class, which exported pages and tests find it by: `site-faq-item`. */
  readonly className: string;
  readonly title: ReactNode;
  readonly group?: string | undefined;
  readonly opening: Opening;
  /** With `lines`, its list draws them: {@link disclosureLines}. */
  readonly look?: DisclosureLook;
  readonly children: ReactNode;
}) {
  const box = useBox();
  const first = useIsFirstShown();
  const classes = CLASSES[look][iconSide];
  const arrow = icon === "arrow";
  const root = `${className}${arrow ? " collapse-arrow" : " group/disclosure"} collapse`;
  return (
    <details
      className={
        look === "boxes"
          ? box(`${root} border border-base-300 bg-base-100`)
          : // Straight on the section, so its focus ring is in the text's colour, as that reads there.
            `${root} rounded-none outline-current`
      }
      name={group}
      open={openFirst === "first" && first}
    >
      <summary
        className={`collapse-title font-semibold${classes.title}${arrow ? classes.arrow : ""}`}
      >
        {title}
        {arrow ? null : <PlusIcon side={classes.plus} />}
      </summary>
      <div className={`collapse-content${classes.content} [&_p+p]:mt-2 ${RICH_TEXT_LIST_CLASSES}`}>
        {children}
      </div>
    </details>
  );
}

/**
 * A plus while its {@link Disclosure} is closed and a minus while it's open. Drawings, as daisyUI's
 * own are text, which a screen reader reads out with the title.
 */
function PlusIcon({ side }: { readonly side: string }) {
  return (
    <span className={`absolute top-1/2 -translate-y-1/2 ${side}`}>
      <span className="group-open/disclosure:hidden">
        <StrokeIcon path="M5 12h14M12 5v14" />
      </span>
      <span className="hidden group-open/disclosure:block">
        <StrokeIcon path="M5 12h14" />
      </span>
    </span>
  );
}
