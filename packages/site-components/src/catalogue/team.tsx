import { optionsOf, t } from "@webforge/i18n/components";
import type { ImageValue } from "@webforge/model";
import { type ReactNode, use } from "react";
import { useBox, useFaded } from "../box-text.js";
import { CARD_ROWS, cardPictureSizes, twoThenThree } from "../card-rows.js";
import type { ComponentDef } from "../component-def.js";
import { defineComponent } from "../define.js";
import {
  contentWidthClass,
  defineSection,
  SectionWidthContext,
  TEXT_FIELD,
  TITLE_FIELD,
} from "../frame.js";
import { CARD_HOVER_FIELDS, hoverClasses } from "../motion.js";
import { PlacedPicture, pictureField, pictureRatio, placedPicture } from "../picture.js";
import type { RenderContext } from "../schema.js";
import { createItemsContext, starterItems } from "../section-items.js";
import { BodyText, SectionHeader, SectionTitle } from "../typography.js";

const TEAM_LAYOUTS = ["cards", "round", "list"] as const;
type TeamLayout = (typeof TEAM_LAYOUTS)[number];

/** The grid each layout lays its people out in, the slot's own element. */
const GRID_CLASS = {
  cards: CARD_ROWS.twoThreeGap6,
  round: CARD_ROWS.twoFourGap10,
  list: CARD_ROWS.twoGap8,
} as const satisfies Record<TeamLayout, string>;

/** The layout of the Team section a person is in, and its cards' hover effect's classes. */
const [TeamItems, useTeamItems] = createItemsContext<TeamLayout>("cards");

/**
 * The people behind the business (F-ED-6's team): a title, an introduction and people, each a photo,
 * a name, what they do and a few words, edited on the canvas and as a list in the Edit panel. Laid
 * out as cards with the photo on top, as round photos with centred text, or as a list in two
 * columns, each photo beside its words. A grid, so people read in order along each row.
 */
const team = defineSection({
  label: t("section.team"),
  icon: "users",
  name: "team",
  category: t("category.team"),
  variants: optionsOf("field.teamLayout.", TEAM_LAYOUTS),
  fields: {
    title: TITLE_FIELD,
    text: TEXT_FIELD,
    items: { kind: "slot", label: t("field.teamMembers"), allow: ["TeamMember"] },
    // Every card alike under the pointer, those added later too (F-DS-5, 2.12).
    ...CARD_HOVER_FIELDS,
  },
  defaults: {
    contentWidth: "wide",
    title: t("starter.teamTitle"),
    text: `<p>${t("starter.teamText")}</p>`,
    items: starterItems(
      "TeamMember",
      "team-member",
      Array.from({ length: 3 }, () => ({
        name: t("starter.teamMemberName"),
        role: t("starter.teamMemberRole"),
        text: `<p>${t("starter.teamMemberText")}</p>`,
      })),
    ),
  },
  render: ({ values, slots }) => {
    const Items = slots.items;
    return (
      <div className={`mx-auto ${contentWidthClass(values.contentWidth)} space-y-10`}>
        <SectionHeader title={values.title} text={values.text} align="narrow" />
        <TeamItems layout={values.variant} hover={hoverClasses(values, "card")}>
          <Items className={GRID_CLASS[values.variant]} />
        </TeamItems>
      </div>
    );
  },
});

/** A person as their section's layout draws them. */
function TeamMemberView({
  photo,
  name,
  role,
  text,
  context,
}: {
  readonly photo: ImageValue | undefined;
  readonly name: ReactNode;
  readonly role: ReactNode;
  readonly text: ReactNode;
  readonly context: RenderContext;
}) {
  const { layout, hover } = useTeamItems();
  const box = useBox();
  const faded = useFaded();
  const sectionPx = use(SectionWidthContext);
  const picture = (className: string, sizes: string, pictureClassName?: string) => (
    <PlacedPicture
      placed={photo}
      context={context}
      sizes={sizes}
      {...(pictureClassName === undefined ? {} : { pictureClassName })}
      className={`${className} object-cover`}
    />
  );
  const words = (
    <>
      <SectionTitle size="small">{name}</SectionTitle>
      <p className={faded("text-sm")}>{role}</p>
      <BodyText className="mt-3">{text}</BodyText>
    </>
  );
  if (layout === "round") {
    return (
      <div className={`site-team-member flex flex-col items-center text-center${hover}`}>
        {picture("mb-4 size-32 rounded-full", "128px")}
        {words}
      </div>
    );
  }
  if (layout === "list") {
    return (
      <div className={`site-team-member flex items-start gap-6${hover}`}>
        {/* On the `<picture>`, the row's own item: a long text beside it would squash it (#3034). */}
        {picture("size-24 rounded-box", "96px", "shrink-0")}
        {/* A long word breaks: the photo gives no room for it. */}
        <div className="wrap-anywhere">{words}</div>
      </div>
    );
  }
  const shown = placedPicture(photo, context);
  const cardSizes = cardPictureSizes({
    across: twoThenThree(768),
    sectionPx,
    shape: 1,
    ratio: shown === null ? 1 : pictureRatio(shown),
  });
  return (
    <div
      className={box(
        `site-team-member wf-card flex flex-col overflow-hidden rounded-box bg-base-200${hover}`,
      )}
    >
      {picture("aspect-square w-full", cardSizes)}
      <div className="p-6">{words}</div>
    </div>
  );
}

/** One person of a Team section: a photo, a name, what they do and a few words. */
const teamMember = defineComponent({
  label: t("element.teamMember"),
  icon: "user-round",
  place: "child",
  // Its card, as `useBox` fills it: what its text is measured on (#3026).
  ownSurface: [{ draws: { box: "card" }, whenParent: { variant: "cards" } }],
  fields: {
    photo: pictureField(t("field.photo")),
    name: { kind: "text", label: t("field.teamMemberName"), inline: true },
    role: { kind: "text", label: t("field.teamMemberRole"), inline: true },
    text: TEXT_FIELD,
  },
  defaults: {
    name: t("starter.teamMemberName"),
    role: t("starter.teamMemberRole"),
    text: `<p>${t("starter.teamMemberText")}</p>`,
  },
  render: ({ values, context }) => (
    <TeamMemberView
      photo={values.photo}
      name={values.name}
      role={values.role}
      text={values.text}
      context={context}
    />
  ),
});

/** The Team section and its people. */
export const teamComponents: Readonly<Record<string, ComponentDef>> = {
  Team: team,
  TeamMember: teamMember,
};
