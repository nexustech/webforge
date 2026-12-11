import { t } from "@webforge/i18n/components";
import type { SiteText } from "@webforge/i18n/site-text";
import { bindingOf } from "@webforge/model";
import type { ReactNode } from "react";
import { defineComponent } from "../define.js";
import { type Embed, mapEmbed, videoEmbed } from "../embed.js";
import { EmbedFrame, type EmbedKind, EmptyEmbedFrame } from "../embed-frame.js";
import {
  type ContentWidth,
  contentWidthClass,
  defineSection,
  MARGIN_FIELD,
  marginClasses,
  narrowerWidth,
} from "../frame.js";
import type { ComponentDef } from "../library.js";
import {
  ENTRANCE_FIELDS,
  entranceAttributes,
  entranceBehaviours,
  entranceClasses,
} from "../motion.js";
import { optionsOf } from "../options.js";
import type { ElementHint, RenderContext } from "../schema.js";
import { SectionIntro, SectionTitle } from "../typography.js";

const EMBED_LAYOUTS = ["stacked", "split"] as const;
const layoutVariants = optionsOf("field.embedLayout.", EMBED_LAYOUTS);

/** `value` as text, if it is some: what a plain text field holds in the export. */
const plainText = (value: unknown) =>
  typeof value === "string" && value.trim() !== "" ? value : undefined;

/**
 * A section's title and text, and its embed: above it, centred (`stacked`), or beside it on wide
 * screens (`split`), `width` wide at most (3.21). Without an embed yet, the title and text alone,
 * no wider than Medium beside nothing, as the stacked layout draws them.
 */
function EmbedSection({
  layout,
  width,
  title,
  text,
  embed,
  kind,
  frameTitle,
  siteText,
}: {
  readonly layout: (typeof EMBED_LAYOUTS)[number];
  readonly width: ContentWidth;
  readonly title: ReactNode;
  readonly text: ReactNode;
  readonly embed: Embed | null;
  readonly kind: EmbedKind;
  readonly frameTitle: string;
  readonly siteText: SiteText;
}) {
  const frame =
    embed === null ? null : (
      <EmbedFrame embed={embed} kind={kind} title={frameTitle} siteText={siteText} />
    );
  if (layout === "split" && frame !== null) {
    return (
      <div
        className={`mx-auto grid ${contentWidthClass(width)} items-center gap-10 md:grid-cols-2`}
      >
        <div>
          <SectionTitle>{title}</SectionTitle>
          <SectionIntro className="mt-4">{text}</SectionIntro>
        </div>
        {frame}
      </div>
    );
  }
  return (
    <div
      className={`mx-auto ${contentWidthClass(layout === "split" ? narrowerWidth(width, "medium") : width)} space-y-8`}
    >
      <div className="text-center">
        <SectionTitle>{title}</SectionTitle>
        <SectionIntro className="mt-4">{text}</SectionIntro>
      </div>
      {frame}
    </div>
  );
}

/**
 * A YouTube or Vimeo video with a title and text (F-CM-4). The video loads only when the visitor
 * plays it, in YouTube's privacy-enhanced player or Vimeo's with Do Not Track; until then the page
 * asks nothing of either (C8, B7). An address that isn't a YouTube or Vimeo video shows no video.
 */
const video = defineSection({
  label: t("section.video"),
  // From another site: it may set cookies once it loads, which the privacy page says (#1995).
  embedsThirdParty: true,
  name: "video",
  category: t("category.media"),
  variants: layoutVariants,
  fields: {
    title: { kind: "text", label: t("field.title"), inline: true },
    text: { kind: "richtext", label: t("field.text"), inline: true },
    address: {
      kind: "text",
      label: t("field.videoAddress"),
      help: t("field.videoAddress.help"),
    },
  },
  defaults: {
    title: t("starter.videoTitle"),
    text: `<p>${t("starter.videoText")}</p>`,
    address: "",
    // Beside the text, its embed was Wide before 3.21; format 10 keeps those saved then.
    contentWidth: "medium",
  },
  frame: () => "bg-base-100",
  behaviours: ["embed"],
  render: ({ values, context }) => (
    <EmbedSection
      layout={values.variant}
      width={values.contentWidth}
      title={values.title}
      text={values.text}
      embed={videoEmbed(plainText(values.address) ?? "")}
      kind="video"
      siteText={context.siteText}
      frameTitle={plainText(values.title) ?? context.siteText("siteText.embed.videoTitle")}
    />
  ),
});

/** The address a Map shows: its Site Settings value when bound (1.17), else its own text. */
function mapAddress(values: Readonly<Record<string, unknown>>, context: RenderContext): string {
  const key = bindingOf(values.bindings, "address");
  return (key === undefined ? plainText(values.address) : context.setting(key)) ?? "";
}

/**
 * A map of the business's address, with a title and text (F-CM-4): Google Maps' map of the
 * address, or OpenStreetMap's from a link to it. The address can be the one in Site Settings, so
 * it changes with it on every page (1.17). The map loads only when the visitor asks for it; until
 * then the page asks nothing of the map's site (C8, B7).
 */
const map = defineSection({
  label: t("section.map"),
  // From another site: it may set cookies once it loads, which the privacy page says (#1995).
  embedsThirdParty: true,
  name: "map",
  category: t("category.contact"),
  variants: layoutVariants,
  fields: {
    title: { kind: "text", label: t("field.title"), inline: true },
    text: { kind: "richtext", label: t("field.text"), inline: true },
    address: {
      kind: "text",
      label: t("field.mapAddress"),
      help: t("field.mapAddress.help"),
      bindable: ["contact.address"],
    },
  },
  defaults: {
    title: t("starter.mapTitle"),
    text: `<p>${t("starter.mapText")}</p>`,
    address: "",
    // Beside the text, its embed was Wide before 3.21; format 10 keeps those saved then.
    contentWidth: "medium",
  },
  frame: () => "bg-base-100",
  behaviours: ["embed"],
  render: ({ values, context }) => (
    <EmbedSection
      layout={values.variant}
      width={values.contentWidth}
      title={values.title}
      text={values.text}
      embed={mapEmbed(mapAddress(values, context))}
      kind="map"
      siteText={context.siteText}
      frameTitle={plainText(values.title) ?? context.siteText("siteText.embed.mapTitle")}
    />
  ),
});

/** An embed element's own fields: what screen readers call it, its margin and its entrance. */
const ELEMENT_FIELDS = {
  name: { kind: "text", label: t("field.embedName"), help: t("field.embedName.help") },
  margin: MARGIN_FIELD,
  ...ENTRANCE_FIELDS,
} as const;

/**
 * An embed element's frame (2.11): the sections' click-to-load player or map, among a section's
 * other elements. Without an address it shows nothing in the export, and on the canvas a hint
 * saying what to fill in, so it can still be found and selected. Called as a function, not drawn as
 * a component: its `<div>` must be the element's root, where the Appearance group's classes go
 * (2.22, `withAppearance`); a component at the root would be left without them (#622).
 */
function embedElement({
  name,
  embed,
  kind,
  missing,
  values,
  context,
}: {
  readonly name: string;
  readonly embed: Embed | null;
  readonly kind: EmbedKind;
  /** What it lacks while it shows no embed, for the canvas's hint. */
  readonly missing: ElementHint;
  readonly values: Readonly<Record<string, unknown>>;
  readonly context: RenderContext;
}) {
  // Bound to an empty Site Settings value: filled in there, as other bound elements say.
  const key = bindingOf(values.bindings, "address");
  // A preview's: its frame, empty, to see its look against (#1450).
  if (embed === null && context.emptyEmbed === true) {
    return (
      <div
        className={`site-${name}${marginClasses(values.margin)}${entranceClasses(values)}`}
        {...entranceAttributes(values)}
      >
        <EmptyEmbedFrame kind={kind} />
      </div>
    );
  }
  const hint =
    embed !== null
      ? undefined
      : key === undefined
        ? context.elementHint?.(missing)
        : context.emptySetting?.(key);
  if (embed === null && (hint === undefined || hint === null)) return null;
  return (
    <div
      className={`site-${name}${marginClasses(values.margin)}${entranceClasses(values)}`}
      {...entranceAttributes(values)}
    >
      {embed === null ? (
        // Only on the canvas, whose site CSS has only the site's own classes: styled inline.
        <p
          style={{
            padding: "1.5rem",
            border: "2px dashed",
            borderRadius: "0.5rem",
            textAlign: "center",
          }}
        >
          {hint}
        </p>
      ) : (
        <EmbedFrame
          embed={embed}
          kind={kind}
          siteText={context.siteText}
          title={
            plainText(values.name) ??
            context.siteText(
              kind === "video" ? "siteText.embed.videoTitle" : "siteText.embed.mapTitle",
            )
          }
        />
      )}
    </div>
  );
}

/**
 * A YouTube or Vimeo video among a section's elements (2.11, F-CM-4): the Video section's player
 * alone, loaded only when the visitor plays it.
 */
const embedVideo = defineComponent({
  label: t("element.embedVideo"),
  // From another site: it may set cookies once it loads, which the privacy page says (#1995).
  embedsThirdParty: true,
  category: t("category.media"),
  fields: {
    address: {
      kind: "text",
      label: t("field.videoAddress"),
      help: t("field.videoAddress.help"),
    },
    ...ELEMENT_FIELDS,
  },
  defaults: { address: "", name: "" },
  // The behaviour only for a video there is: an address that isn't one exports nothing.
  behaviours: (values) => [
    ...(videoEmbed(plainText(values.address) ?? "") === null ? [] : (["embed"] as const)),
    ...entranceBehaviours(values),
  ],
  render: ({ values, context }) =>
    embedElement({
      name: "embed-video",
      embed: videoEmbed(plainText(values.address) ?? ""),
      kind: "video",
      missing: "videoAddress",
      values,
      context,
    }),
});

/**
 * A map among a section's elements (2.11, F-CM-4): the Map section's map alone, of an address,
 * the one in Site Settings when bound, loaded only when the visitor asks for it.
 */
const embedMap = defineComponent({
  label: t("element.embedMap"),
  // From another site: it may set cookies once it loads, which the privacy page says (#1995).
  embedsThirdParty: true,
  category: t("category.contact"),
  fields: {
    address: {
      kind: "text",
      label: t("field.mapAddress"),
      help: t("field.mapAddress.help"),
      bindable: ["contact.address"],
    },
    ...ELEMENT_FIELDS,
  },
  defaults: { address: "", name: "" },
  // The behaviour only for a map there is. Bound to Site Settings, whose address isn't known here,
  // it is listed, as the address may be filled in.
  behaviours: (values) => [
    ...(bindingOf(values.bindings, "address") !== undefined ||
    mapEmbed(plainText(values.address) ?? "") !== null
      ? (["embed"] as const)
      : []),
    ...entranceBehaviours(values),
  ],
  render: ({ values, context }) =>
    embedElement({
      name: "embed-map",
      embed: mapEmbed(mapAddress(values, context)),
      kind: "map",
      missing: "mapAddress",
      values,
      context,
    }),
});

/** The embeds family: a video or a map from another site, as a section or as an element. */
export const embedsComponents: Readonly<Record<string, ComponentDef>> = {
  Video: video,
  Map: map,
  EmbedVideo: embedVideo,
  EmbedMap: embedMap,
};
