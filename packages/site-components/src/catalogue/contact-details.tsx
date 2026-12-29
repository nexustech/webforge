import { optionsOf, t } from "@webforge/i18n/components";
import type { BindableSetting } from "@webforge/model";
import type { ReactNode } from "react";
import { useFaded } from "../box-text.js";
import type { ComponentDef } from "../component-def.js";
import { FooterColumnTitle } from "../footer-column.js";
import { contentWidthClass, defineSection, TEXT_FIELD, TITLE_FIELD } from "../frame.js";
import { openingHoursLines } from "../opening-hours.js";
import type { RenderContext } from "../schema.js";
import { SectionHeader, SectionIntro, SectionTitle } from "../typography.js";

const CONTACT_LAYOUTS = ["split", "stacked"] as const;

/** A part's small heading, under the section's title. */
function PartTitle({ children }: { readonly children: ReactNode }) {
  return <SectionTitle size="small">{children}</SectionTitle>;
}

/**
 * A Site Settings value (1.17): the value, else the canvas's hint to fill it in, else (in the
 * export) `null`, so an empty value leaves its line out.
 */
const settingOf = (context: RenderContext, key: BindableSetting): string | ReactNode | null =>
  context.setting(key) ?? context.emptySetting?.(key) ?? null;

/**
 * The business's opening hours, one line for each group of days, and the note under them. The
 * canvas asks for a note only while there are no hours: with hours, one isn't needed (#3062).
 */
function Hours({ context }: { readonly context: RenderContext }) {
  const faded = useFaded();
  const lines = openingHoursLines(context.openingHours ?? [], context.siteText, context.language);
  const note =
    lines.length > 0
      ? (context.setting("contact.openingHoursNote") ?? null)
      : settingOf(context, "contact.openingHoursNote");
  return (
    <div className="space-y-3">
      <PartTitle>{context.siteText("siteText.openingHours")}</PartTitle>
      {lines.length > 0 && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1">
          {lines.map((line) => (
            <div className="contents" key={`${line.days} ${line.opens}`}>
              <dt className="font-medium">{line.days}</dt>
              <dd>
                <time dateTime={line.opens}>{line.opensText}</time>–
                <time dateTime={line.closes}>{line.closesText}</time>
              </dd>
            </div>
          ))}
        </dl>
      )}
      {note !== null && <p className={faded("text-sm")}>{note}</p>}
    </div>
  );
}

/**
 * One contact detail: its label and its value, a link if `href` gives one. An empty value shows the
 * canvas's hint to fill it in, and leaves the line out of the export.
 */
function Detail({
  label,
  value,
  hint,
  href,
  multiline = false,
}: {
  readonly label: string;
  readonly value: string | undefined;
  readonly hint: ReactNode;
  readonly href?: (value: string) => string;
  readonly multiline?: boolean;
}) {
  if (value === undefined && (hint === undefined || hint === null)) return null;
  return (
    <p>
      <span className="font-medium">{label}: </span>
      {value === undefined ? (
        hint
      ) : multiline ? (
        // A line break for each of the address's lines: the export's formatter joins text lines.
        value
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter((line) => line !== "")
          .flatMap((line, index) =>
            // biome-ignore lint/suspicious/noArrayIndexKey: a line break between the address's lines, which hold no state.
            index === 0 ? [line] : [<br key={index} />, line],
          )
      ) : href === undefined ? (
        value
      ) : (
        <a className="link" href={href(value)}>
          {value}
        </a>
      )}
    </p>
  );
}

/** The contact details {@link Contact} lists. */
const CONTACT_KEYS = ["contact.address", "contact.phone", "contact.email"] as const;

/** The business's address, phone number and email address, each a line when it has one. */
function Contact({ context }: { readonly context: RenderContext }) {
  const detail = (key: (typeof CONTACT_KEYS)[number]) => ({
    value: context.setting(key),
    hint: context.emptySetting?.(key),
  });
  return (
    <div className="space-y-3">
      <PartTitle>{context.siteText("siteText.contactUs")}</PartTitle>
      <address className="space-y-2 not-italic">
        <Detail
          label={context.siteText("siteText.address")}
          multiline
          {...detail("contact.address")}
        />
        <Detail
          label={context.siteText("siteText.phone")}
          {...detail("contact.phone")}
          href={(number) => context.href({ kind: "phone", number, newTab: false })}
        />
        <Detail
          label={context.siteText("siteText.email")}
          {...detail("contact.email")}
          href={(address) => context.href({ kind: "email", address, newTab: false })}
        />
      </address>
    </div>
  );
}

/**
 * The section's parts that are on and have something to say: a value from Site Settings, or on the
 * canvas its hint. One with neither, as in the export of a site with no details, is left out here,
 * heading and all, so the other isn't laid out beside an empty half (#1558).
 */
function partsOf(
  { showHours, showContact }: { readonly showHours: boolean; readonly showContact: boolean },
  context: RenderContext,
): ReactNode[] {
  const has = (key: BindableSetting) => settingOf(context, key) !== null;
  const parts: ReactNode[] = [];
  if (showHours && ((context.openingHours ?? []).length > 0 || has("contact.openingHoursNote"))) {
    parts.push(<Hours key="hours" context={context} />);
  }
  if (showContact && CONTACT_KEYS.some(has)) {
    parts.push(<Contact key="contact" context={context} />);
  }
  return parts;
}

/**
 * The business's opening hours and contact details (2.8, S1 item 12), from Site Settings (1.17):
 * typed once there, they change on every page that shows them. The hours are a list of days and
 * times with their note; the contact details are the address, and the phone number and email
 * address as links. Either part can be hidden; they sit side by side on wide screens, or one
 * above the other. An empty value leaves its line out of the export, and a part with none its
 * heading too; the canvas shows where to fill it in.
 */
const contactDetails = defineSection({
  label: t("section.contactDetails"),
  icon: "clock",
  // Site Settings' opening hours and contact details, each part while it's on: the page's
  // structured data says what the page shows (#1995).
  showsBusiness: [
    { fact: "hours", off: "showHours" },
    { fact: "contact.address", off: "showContact" },
    { fact: "contact.phone", off: "showContact" },
    { fact: "contact.email", off: "showContact" },
  ],
  name: "contact",
  category: t("category.contact"),
  variants: optionsOf("field.contactLayout.", CONTACT_LAYOUTS),
  fields: {
    title: TITLE_FIELD,
    text: TEXT_FIELD,
    showHours: { kind: "toggle", label: t("field.showHours"), help: t("field.showHours.help") },
    showContact: {
      kind: "toggle",
      label: t("field.showContact"),
      help: t("field.showContact.help"),
    },
  },
  defaults: {
    contentWidth: "medium",
    title: t("starter.contactDetailsTitle"),
    text: `<p>${t("starter.contactDetailsText")}</p>`,
    showHours: true,
    showContact: true,
  },
  // In a Footer column (5.39): its title, text and parts one under another, without its frame.
  column: ({ values, context }) => (
    <div className="site-contact space-y-4">
      <FooterColumnTitle>{values.title}</FooterColumnTitle>
      <SectionIntro className="text-sm">{values.text}</SectionIntro>
      {partsOf(values, context)}
    </div>
  ),
  render: ({ values, context }) => {
    const parts = partsOf(values, context);
    return (
      <div className={`mx-auto ${contentWidthClass(values.contentWidth)} space-y-8`}>
        <SectionHeader title={values.title} text={values.text} />
        {parts.length > 0 && (
          <div
            className={
              values.variant === "split" && parts.length === 2
                ? "grid gap-8 md:grid-cols-2"
                : "space-y-8"
            }
          >
            {parts}
          </div>
        )}
      </div>
    );
  },
});

/** The contact-details family: Opening hours and contact. */
export const contactDetailsComponents: Readonly<Record<string, ComponentDef>> = {
  ContactDetails: contactDetails,
};
