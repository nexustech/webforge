import { optionsOf, t } from "@webforge/i18n/components";
import { type SiteText, siteTextFor } from "@webforge/i18n/site-text";
import { httpsAddress, type NodeDoc, newsletterUnset } from "@webforge/model";
import { createContext, type ReactNode, useContext } from "react";
import type { Collects } from "../collects.js";
import type { ComponentDef } from "../component-def.js";
import { defineComponent } from "../define.js";
import { FooterColumnTitle } from "../footer-column.js";
import {
  addressTarget,
  FORM_FIELD_KINDS,
  FormField,
  type FormFieldKind,
  type FormTarget,
  formAction,
  netlifyFormName,
  SiteForm,
} from "../form.js";
import {
  type ContentWidth,
  contentWidthClass,
  defineSection,
  MARGIN_FIELD,
  marginClasses,
  smallLineField,
  TEXT_FIELD,
  TITLE_FIELD,
} from "../frame.js";
import {
  ENTRANCE_FIELDS,
  entranceAttributes,
  entranceBehaviours,
  entranceClasses,
} from "../motion.js";
import type { ButtonPlace } from "../on-ground.js";
import { plainText } from "../plain-text.js";
import type { FieldDef, FormUnset, RenderContext } from "../schema.js";
import { SectionHeader, SectionIntro } from "../typography.js";

const FORM_LAYOUTS = ["stacked", "split"] as const;
const layoutVariants = FORM_LAYOUTS.map((value) => ({
  label: t(`field.formLayout.${value}`),
  value,
  // Stacked, a form keeps its own measure, narrower than every content width (3.21).
  ...(value === "stacked" ? { hides: ["contentWidth"] as const } : {}),
}));

/**
 * The labels that stay in English whatever the site's language (6.12): the name Netlify Forms keep a
 * form's messages under, so a change of language keeps its inbox, and a new Form's starter fields,
 * written into the page once as any starter text is.
 */
const english = siteTextFor("en");

/** `value` as text with no space around it, if it is some ({@link plainText}). */
const trimmedText = (value: unknown) => plainText(value)?.trim();

/**
 * What a form posting to Site Settings' service is called: what screen readers hear, and the base
 * of its name in Netlify Forms (4.2): "Contact form", or a Form's own label ("Booking request").
 * `undefined` for any other element.
 */
export function serviceFormLabel(node: {
  readonly type: string;
  readonly props: Readonly<Record<string, unknown>>;
}): string | undefined {
  if (node.type === "ContactForm") return english("siteText.form.contact");
  if (node.type === "Form") return trimmedText(node.props.label) ?? t("starter.formLabel");
  return undefined;
}

/**
 * A section's title and text, and its form: above it, centred (`stacked`), or beside it on wide
 * screens (`split`).
 */
function FormSection({
  layout,
  width,
  title,
  text,
  form,
}: {
  readonly layout: (typeof FORM_LAYOUTS)[number];
  readonly width: ContentWidth;
  readonly title: ReactNode;
  readonly text: ReactNode;
  readonly form: ReactNode;
}) {
  if (layout === "split") {
    return (
      <div className={`mx-auto grid ${contentWidthClass(width)} items-start gap-10 md:grid-cols-2`}>
        <SectionHeader title={title} text={text} />
        {form}
      </div>
    );
  }
  return (
    <div className="mx-auto max-w-xl space-y-8">
      <SectionHeader title={title} text={text} align="centre" />
      {form}
    </div>
  );
}

/** A field name a newsletter service may use (`EMAIL`, `fields[email]`); `email` for any other. */
export function emailFieldName(value: unknown): string {
  const text = trimmedText(value);
  return text !== undefined && /^[A-Za-z0-9_.[\]-]{1,64}$/.test(text) ? text : "email";
}

/** Where a Newsletter posts: its own form address, if it is an `https://` one. */
function newsletterTarget(value: unknown): FormTarget | FormUnset {
  const action = httpsAddress(value);
  return action === undefined ? (newsletterUnset(value) ?? "insecure") : addressTarget(action);
}

/**
 * A contact form (F-CM-1): a name, an email address, a phone number if asked, and a message, sent
 * to the form service chosen in Site Settings (B3) as a plain HTML POST, with the honeypot (B6).
 * Without a service it draws and sends nowhere, and the canvas says where to choose one.
 */
const contactForm = defineSection({
  label: t("section.contactForm"),
  icon: "mail",
  name: "contact-form",
  // The check that a robot didn't send it at once (3.7, B6).
  behaviours: ["form"],
  // A visitor's message, through Site Settings' form service (#1643).
  collects: { what: "message" },
  category: t("category.contact"),
  variants: layoutVariants,
  fields: {
    title: TITLE_FIELD,
    text: TEXT_FIELD,
    askPhone: { kind: "toggle", label: t("field.askPhone") },
    buttonLabel: { kind: "text", label: t("field.buttonLabel") },
  },
  defaults: {
    title: t("starter.contactFormTitle"),
    text: `<p>${t("starter.contactFormText")}</p>`,
    askPhone: false,
    buttonLabel: t("starter.contactFormButton"),
    contentWidth: "wide",
  },
  render: ({ id, values, context }) => (
    <FormSection
      layout={values.variant}
      width={values.contentWidth}
      title={values.title}
      text={values.text}
      form={
        <SiteForm
          target={formAction(context.formService, context.thanksPage, netlifyFormName(context, id))}
          label={context.siteText("siteText.form.contact")}
          submitLabel={trimmedText(values.buttonLabel) ?? t("starter.contactFormButton")}
          hint={context.formHint}
          siteText={context.siteText}
        >
          <FormField
            kind="text"
            name="name"
            siteText={context.siteText}
            label={context.siteText("siteText.form.name")}
            id={`${id}-name`}
            autoComplete="name"
            required
          />
          <FormField
            kind="email"
            name="email"
            siteText={context.siteText}
            label={context.siteText("siteText.form.email")}
            id={`${id}-email`}
            required
          />
          {values.askPhone && (
            <FormField
              kind="phone"
              name="phone"
              siteText={context.siteText}
              label={context.siteText("siteText.form.phone")}
              id={`${id}-phone`}
            />
          )}
          <FormField
            kind="message"
            name="message"
            siteText={context.siteText}
            label={context.siteText("siteText.form.message")}
            id={`${id}-message`}
            required
          />
        </SiteForm>
      }
    />
  ),
});

/**
 * A newsletter signup (F-CM-6, G17): an email address, and a name if asked, posted to the address
 * the newsletter service gives its own signup form. No service is built in (GA3); the honeypot
 * comes with it. An address that isn't `https://` posts nowhere.
 */
/** What a sign-up's form is drawn from: {@link SIGN_UP_FIELDS}, and its button's text. */
type SignUpValues = {
  readonly action: unknown;
  readonly buttonLabel: unknown;
  readonly askName: boolean;
  readonly emailName: unknown;
  readonly consent: string | undefined;
};

/**
 * The fields of a sign-up, besides its button's text: the Newsletter's, and the Hero's Email
 * sign-up (#1637), so the two never drift.
 */
export const SIGN_UP_FIELDS = {
  askName: { kind: "toggle", label: t("field.askName") },
  action: {
    kind: "text",
    label: t("field.formAddress"),
    help: t("field.formAddress.help"),
    sensitive: true,
  },
  emailName: {
    kind: "text",
    label: t("field.emailFieldName"),
    help: t("field.emailFieldName.help"),
  },
  // Empty until the owner writes it, so no published form says what they never chose (#1638).
  consent: smallLineField(t("field.consent"), t("field.consent.help")),
} as const satisfies Readonly<Record<string, FieldDef>>;

/** {@link SIGN_UP_FIELDS}' values in a new section, and in one stored without them. */
export const SIGN_UP_DEFAULTS = { askName: false, action: "", emailName: "email", consent: "" };

/** What a component with {@link SIGN_UP_FIELDS} collects (#1643). */
export const SIGN_UP_COLLECTS = {
  what: "signup",
  addressField: "action",
  emailNameField: "emailName",
} as const satisfies Collects;

/**
 * A sign-up's form: an email address, and a name if it asks for one, with its consent line under
 * the button (#1638). The same in the Newsletter's section, in a Footer column (5.39) and, in a
 * `row`, in the Hero (#1637).
 */
export function NewsletterForm({
  id,
  values,
  context,
  row = false,
  buttonPlace,
  className,
}: {
  readonly id: string;
  readonly values: SignUpValues;
  readonly context: RenderContext;
  readonly row?: boolean;
  readonly buttonPlace?: ButtonPlace;
  readonly className?: string;
}) {
  return (
    <SiteForm
      target={newsletterTarget(values.action)}
      hint={context.formHint}
      siteText={context.siteText}
      label={context.siteText("siteText.form.newsletter")}
      submitLabel={trimmedText(values.buttonLabel) ?? t("starter.newsletterButton")}
      consent={{ id: `${id}-consent`, text: values.consent }}
      row={row}
      buttonPlace={buttonPlace}
      {...(className === undefined ? {} : { className })}
    >
      {values.askName && (
        <FormField
          kind="text"
          name="name"
          siteText={context.siteText}
          label={context.siteText("siteText.form.name")}
          id={`${id}-name`}
          autoComplete="name"
        />
      )}
      <FormField
        kind="email"
        name={emailFieldName(values.emailName)}
        siteText={context.siteText}
        label={context.siteText("siteText.form.email")}
        id={`${id}-email`}
        required
      />
    </SiteForm>
  );
}

/** The Newsletter's button text goes after its first field, where it always was. */
const { askName, ...afterButton } = SIGN_UP_FIELDS;

const newsletter = defineSection({
  label: t("section.newsletter"),
  icon: "mails",
  name: "newsletter",
  behaviours: ["form"],
  // An email address, posted to the person's own service's address (#1643).
  collects: SIGN_UP_COLLECTS,
  category: t("category.contact"),
  variants: layoutVariants,
  fields: {
    title: TITLE_FIELD,
    text: TEXT_FIELD,
    askName,
    buttonLabel: { kind: "text", label: t("field.buttonLabel") },
    ...afterButton,
  },
  defaults: {
    title: t("starter.newsletterTitle"),
    text: `<p>${t("starter.newsletterText")}</p>`,
    ...SIGN_UP_DEFAULTS,
    buttonLabel: t("starter.newsletterButton"),
    contentWidth: "wide",
  },
  // As data too, for the contrast of text on it (#2935). In a Footer column it has the same ground,
  // the Footer's.
  ownSurface: [{ draws: { ground: "base-200" } }],
  frame: () => "bg-base-200",
  // In a Footer column (5.39): its title, text and form one under another, without its frame.
  column: ({ id, values, context }) => (
    <div className="site-newsletter space-y-4">
      <FooterColumnTitle>{values.title}</FooterColumnTitle>
      <SectionIntro className="text-sm">{values.text}</SectionIntro>
      <NewsletterForm id={id} values={values} context={context} />
    </div>
  ),
  render: ({ id, values, context }) => (
    <FormSection
      layout={values.variant}
      width={values.contentWidth}
      title={values.title}
      text={values.text}
      form={<NewsletterForm id={id} values={values} context={context} />}
    />
  ),
});

/**
 * What a form field's submission is called, before it is made unique in its form: `email` for an
 * email address (form services reply to it), else its label in plain letters and digits
 * ("Téléphone" is `telephone`), or `field-<position>` for a label with none of those ("電話").
 */
export function fieldNameBase(kind: FormFieldKind, label: string, position: number): string {
  if (kind === "email") return "email";
  const plain = label
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return plain === "" ? `field-${position}` : plain;
}

/**
 * The names of a form's fields (2.11): each field claims one as it is drawn, in the form's order,
 * made unique in the form (`name`, `name-2`). A field keeps its name while its label and kind do,
 * if it is drawn again alone (on the canvas). Its `id` is the form's id and its name, unique on
 * the page.
 */
export function createFieldNames(formId: string) {
  const claimed = new Map<string, { readonly base: string; readonly name: string }>();
  return {
    claim(nodeId: string, kind: FormFieldKind, label: string): { name: string; id: string } {
      const known = claimed.get(nodeId);
      const position =
        known === undefined ? claimed.size + 1 : [...claimed.keys()].indexOf(nodeId) + 1;
      const base = fieldNameBase(kind, label, position);
      if (known === undefined || known.base !== base) {
        const taken = new Set(
          [...claimed].filter(([other]) => other !== nodeId).map(([, each]) => each.name),
        );
        let name = base;
        for (let count = 2; taken.has(name); count += 1) name = `${base}-${count}`;
        claimed.set(nodeId, { base, name });
      }
      const name = claimed.get(nodeId)?.name ?? base;
      return { name, id: `${formId}-${name}` };
    },
  };
}

/** The names of the form a field is drawn in: none outside a Form, which a field never is. */
const FieldNames = createContext(createFieldNames("form"));

/** A Form field as its Form draws it: its name and id claimed in its form, then 2.8's field. */
function FormFieldElement({
  nodeId,
  kind,
  label,
  required,
  options,
  siteText,
}: {
  readonly nodeId: string;
  readonly kind: FormFieldKind;
  readonly label: string;
  readonly required: boolean;
  readonly options: readonly string[];
  readonly siteText: SiteText;
}) {
  const { name, id } = useContext(FieldNames).claim(nodeId, kind, label);
  return (
    <FormField
      kind={kind}
      name={name}
      id={id}
      label={label === "" ? siteText("siteText.form.untitled") : label}
      siteText={siteText}
      required={required}
      options={options}
    />
  );
}

/**
 * A field of a Form (2.11, S1's form fields): a line of text, an email address, a phone number, a
 * message, a tick box or a choice from a list, with its label, and required if asked (marked, and
 * checked by the browser). Drawn by 2.8's form module, as the form sections' fields are.
 */
const formField = defineComponent({
  label: t("element.formField"),
  icon: "text-cursor-input",
  place: "child",
  fields: {
    kind: {
      kind: "select",
      label: t("field.formFieldKind"),
      options: optionsOf("field.formFieldKind.", FORM_FIELD_KINDS),
    },
    label: { kind: "text", label: t("field.formFieldLabel") },
    required: { kind: "toggle", label: t("field.formFieldRequired") },
    options: {
      kind: "list",
      label: t("field.formFieldOptions"),
      itemLabel: t("field.formFieldOption"),
      fields: { label: { kind: "text", label: t("field.formFieldOption") } },
      defaults: { label: "" },
    },
  },
  defaults: { kind: "text", label: t("starter.formFieldLabel"), required: false, options: [] },
  render: ({ id, values, context }) => (
    <FormFieldElement
      nodeId={id}
      siteText={context.siteText}
      kind={values.kind}
      label={values.label.trim()}
      required={values.required}
      options={values.options.flatMap((item) => {
        const text = typeof item.label === "string" ? item.label.trim() : "";
        return text === "" ? [] : [text];
      })}
    />
  ),
});

/** A starter field of a new Form. */
const starterField = (id: string, kind: FormFieldKind, label: string): NodeDoc => ({
  type: "FormField",
  props: { id, kind, label, required: true, options: [] },
});

/**
 * A form of fields of one's own (2.11, F-CM-1): any of the Form fields, in order, sent to the form
 * service chosen in Site Settings (B3) as a plain HTML POST with the honeypot (B6), as the Contact
 * form section is. Without a service it draws and sends nowhere, and the canvas says where to
 * choose one. A new one asks for a name, an email address and a message.
 */
const form = defineComponent({
  label: t("element.form"),
  icon: "form",
  category: t("category.contact"),
  // A visitor's message, through Site Settings' form service (#1643).
  collects: { what: "message" },
  fields: {
    fields: { kind: "slot", label: t("field.formFields"), allow: ["FormField"] },
    label: { kind: "text", label: t("field.formLabel"), help: t("field.formLabel.help") },
    buttonLabel: { kind: "text", label: t("field.buttonLabel") },
    margin: MARGIN_FIELD,
    ...ENTRANCE_FIELDS,
  },
  defaults: {
    fields: [
      starterField("form-name", "text", english("siteText.form.name")),
      starterField("form-email", "email", english("siteText.form.email")),
      starterField("form-message", "message", english("siteText.form.message")),
    ],
    label: t("starter.formLabel"),
    buttonLabel: t("starter.formButton"),
  },
  behaviours: (values) => [...entranceBehaviours(values), "form"],
  render: ({ id, values, slots, context }) => {
    const Fields = slots.fields;
    return (
      <div
        className={`site-form-element${marginClasses(values.margin)}${entranceClasses(values)}`}
        {...entranceAttributes(values)}
      >
        <FieldNames value={createFieldNames(id)}>
          <SiteForm
            target={formAction(
              context.formService,
              context.thanksPage,
              netlifyFormName(context, id),
            )}
            label={serviceFormLabel({ type: "Form", props: values }) ?? t("starter.formLabel")}
            submitLabel={trimmedText(values.buttonLabel) ?? t("starter.formButton")}
            hint={context.formHint}
            siteText={context.siteText}
          >
            <Fields className="space-y-4" />
          </SiteForm>
        </FieldNames>
      </div>
    );
  },
});

/** The forms family: sections and a Form element that send what a visitor types to a form service. */
export const formsComponents: Readonly<Record<string, ComponentDef>> = {
  ContactForm: contactForm,
  Newsletter: newsletter,
  Form: form,
  FormField: formField,
};
