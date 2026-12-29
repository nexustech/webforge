import { optionsOf, t } from "@webforge/i18n/components";
import { RING_CLASS } from "@webforge/model";
import { colorClass } from "../color-class.js";
import type { ComponentDef } from "../component-def.js";
import { defineComponent } from "../define.js";
import { MARGIN_FIELD, marginClasses } from "../frame.js";
import { SocialLogo, socialName } from "../social-icons.js";
import { ALIGNMENT_FIELD, BUTTON_ALIGN_CLASS } from "./button.js";
import { ICON_COLOURS } from "./icon.js";

const SOCIAL_SIZES = ["small", "medium", "large"] as const;
const SOCIAL_SIZE_CLASS = { small: "size-5", medium: "size-6", large: "size-8" } as const;

/**
 * Links to the site's pages on social networks, each by its logo (PH2-4), from Site Settings →
 * Social & sharing: a profile added there shows on every page at once. Nothing in the export
 * without any.
 */
const socialLinks = defineComponent({
  label: t("element.socialLinks"),
  icon: "at-sign",
  category: t("category.basic"),
  fields: {
    size: {
      kind: "slider",
      label: t("field.size"),
      steps: optionsOf("field.iconSize.", SOCIAL_SIZES),
    },
    color: {
      kind: "color",
      label: t("field.color"),
      help: t("field.socialColor.help"),
      options: optionsOf("field.color.", ICON_COLOURS),
    },
    alignment: ALIGNMENT_FIELD,
    margin: MARGIN_FIELD,
  },
  defaults: { size: "medium", color: "default", alignment: "left" },
  // Its colour colours the logos: held to graphics' 3:1, not text's (#670).
  graphic: true,
  render: ({ values, context }) => {
    const profiles = context.socialProfiles ?? [];
    const className = `site-social flex flex-wrap gap-3 ${BUTTON_ALIGN_CLASS[values.alignment]}${marginClasses(values.margin)}`;
    if (profiles.length === 0) {
      const hint = context.socialHint?.();
      return hint === undefined ? null : <div className={className}>{hint}</div>;
    }
    const logo = `${SOCIAL_SIZE_CLASS[values.size]} ${colorClass("text", values.color)}`.trim();
    return (
      // biome-ignore lint/a11y/noRedundantRoles: Safari and VoiceOver drop a list's semantics without markers.
      <ul className={`${className} m-0 list-none p-0`} role="list">
        {profiles.map((profile, index) => {
          const name = socialName(profile);
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: profiles have no ids, render in the order Site Settings keep them, and hold no state.
            <li key={index}>
              {/* rel="me": the page is the site's own profile there (Mastodon verifies it). */}
              <a
                className={`block ${RING_CLASS}`}
                href={profile.url}
                rel="me"
                aria-label={name}
                title={name}
              >
                <SocialLogo network={profile.network} className={logo} />
              </a>
            </li>
          );
        })}
      </ul>
    );
  },
});

/** Social links (2.9, PH2-4). */
export const socialLinksComponents: Readonly<Record<string, ComponentDef>> = {
  SocialLinks: socialLinks,
};
