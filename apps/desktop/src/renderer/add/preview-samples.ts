import { t } from "@webforge/i18n";
import {
  type BindableSetting,
  exportedAddress,
  type ItemValue,
  type NodeDoc,
  type SiteCollection,
  type SiteDoc,
  type SocialProfile,
  tagPath,
} from "@webforge/model";
import {
  type ComponentLibrary,
  EDITOR_RENDER_CONTEXT,
  type RenderContext,
  type SiteBindings,
} from "@webforge/site-components";
import type { ShownPost } from "../editor/shown-post.js";
import type { SitePosts } from "../editor/site-posts.js";
import { shownPostContext } from "../site-settings/index.js";

/** Where the sample posts' pages are, in their Blog's folder. */
const SAMPLE_FOLDER = "blog";

/** A sample's address on the web: a reserved one, which goes nowhere (#1450). */
const SAMPLE_ADDRESS = "https://example.com";

/** A sample post of a Latest posts preview: its title, the 1st of `month` 2026 and a summary. */
const samplePost = (title: string, month: number): SiteCollection["items"][number] => ({
  pageId: `sample-post-${month}`,
  path: `${SAMPLE_FOLDER}/sample-post-${month}`,
  values: {
    title: { kind: "text", text: title },
    date: { kind: "date", date: `2026-${String(month).padStart(2, "0")}-01` },
    summary: { kind: "text", text: t("add.sample.postSummary") },
  },
});

/**
 * A button without its link yet greyed out, as the canvas draws it (#1256), without the hint's
 * words, which would be too small to read in a preview.
 */
const UNLINKED_BUTTONS: Pick<RenderContext, "elementHint"> = {
  elementHint: (missing) => (missing === "buttonLink" ? "" : undefined),
};

/** The editor's context, as a preview is drawn in without one of its own. */
export const DEFAULT_ITEM_CONTEXT: RenderContext = {
  ...EDITOR_RENDER_CONTEXT,
  ...UNLINKED_BUTTONS,
};

/** Sample profiles for Social links (#1450): reserved addresses, which go nowhere. */
const SAMPLE_PROFILES: readonly SocialProfile[] = (
  ["facebook", "instagram", "linkedin"] as const
).map((network) => ({ network, url: `${SAMPLE_ADDRESS}/${network}` }));

/** The Site Settings values a preview shows where it needs some (#1450): the one set of samples. */
function sampleSettings(): Partial<Record<BindableSetting, string>> {
  return {
    "general.name": t("add.sample.businessName"),
    "contact.businessName": t("add.sample.businessName"),
    "contact.phone": t("add.sample.phone"),
    "contact.email": t("add.sample.email"),
    "contact.address": t("add.sample.address"),
  };
}

/** The contact details *Style this* fills in from the samples where the site has none (#1772). */
const SAMPLE_CONTACT_DETAILS = [
  "contact.businessName",
  "contact.phone",
  "contact.email",
  "contact.address",
] as const satisfies readonly BindableSetting[];

/** A contact detail a preview can show a sample of. */
export type SampleDetail = (typeof SAMPLE_CONTACT_DETAILS)[number];

/**
 * What an item preview is drawn with: its context and, for the person's own item, what tells
 * which samples it shows and why it shows nothing (#1772, #1785).
 */
export type ItemContext = {
  readonly context: RenderContext;
  readonly own?: OwnItemContext | undefined;
};

/** The {@link ItemContext} of the person's own items ({@link ownItemContexts}). */
type SiteItemContext = ItemContext & { readonly own: OwnItemContext };

/** What tells what the person's own item shows of the samples, or why it shows nothing. */
export type OwnItemContext = {
  /** The item's context without any sample. */
  readonly bare: RenderContext;
  /** Each sample filled in, with the context it alone is filled into. */
  readonly samples: readonly { readonly detail: SampleDetail; readonly context: RenderContext }[];
  /** The canvas's context, its hints and all, without the samples: why it shows nothing. */
  readonly hinted: RenderContext;
};

/**
 * What the person's own items are drawn with, in *Style this ‹kind›…* (#1772) and in a shared
 * section's card (`own.bare`, #2837): the canvas's Site Settings (`bindings`), pictures (`image`)
 * and `posts` (#2856), so they show the site's own contact details, images and blog posts as the
 * page does, and the `post` shown (#2904), its title, tags and address to share as in its Blog's
 * design; without one, what is bound to a post shows its own text, as on any other page. A contact
 * detail the site hasn't set is {@link previewContext}'s sample, so Contact buttons without any
 * still show their look; the preview then says so. Without the logo, which only the Header shows,
 * and it has no *Style this…* (#1801), and without the canvas's hints, which are the editor's
 * words, not the site (§8.2): a button without its link is greyed out without them, as the Add
 * panel's.
 */
function ownItemContext(
  bindings: SiteBindings,
  image: RenderContext["image"],
  posts: RenderContext["posts"],
  post: ShownPost | undefined,
): SiteItemContext {
  const { logo: _logo, logoOnDark: _logoOnDark, ...canvas } = bindings;
  const {
    emptySetting: _emptySetting,
    socialHint: _socialHint,
    formHint: _formHint,
    elementHint: _elementHint,
    ...shown
  } = canvas;
  const onPost: ReturnType<typeof shownPostContext> =
    post === undefined ? {} : shownPostContext(post);
  const { emptyItem: _emptyItem, ...ofPost } = onPost;
  const ofSite = { image, ...(posts === undefined ? {} : { posts }) };
  const bare: RenderContext = {
    ...EDITOR_RENDER_CONTEXT,
    ...shown,
    ...UNLINKED_BUTTONS,
    ...ofPost,
    ...ofSite,
  };
  const samples = sampleSettings();
  /** `bare` with the samples of `details` filled in. */
  const filled = (details: readonly SampleDetail[]): RenderContext => {
    const sampled = new Set<BindableSetting>(details);
    return {
      ...bare,
      setting: (key) => bindings.setting(key) ?? (sampled.has(key) ? samples[key] : undefined),
    };
  };
  const missing = SAMPLE_CONTACT_DETAILS.filter((key) => bindings.setting(key) === undefined);
  return {
    context: missing.length === 0 ? bare : filled(missing),
    own: {
      bare,
      samples: missing.map((detail) => ({ detail, context: filled([detail]) })),
      hinted: { ...EDITOR_RENDER_CONTEXT, ...canvas, ...onPost, ...ofSite },
    },
  };
}

/** What of the site its own items are drawn with. */
type SiteDrawnWith = Pick<SiteDoc, "settings" | "media">;

/** What {@link ownItemContexts} reads: every part is asked for, so none is left out unsaid. */
export type OwnItemSources = {
  readonly siteNow: () => SiteDrawnWith;
  /** The canvas's Site Settings. */
  readonly bindingsOf: (settings: SiteDoc["settings"]) => SiteBindings;
  /** The canvas's pictures. */
  readonly imagesOf: (media: SiteDoc["media"]) => RenderContext["image"];
  /** The site's posts, for a Latest posts: the same function until they change (#2856). */
  readonly postsNow: SitePosts;
  /** The post on the page shown, if the items are drawn on it: the same object until it changes (#2904). */
  readonly postNow: () => ShownPost | undefined;
};

/**
 * {@link ownItemContext} for the site now: the same object until its settings (#1772), its Media
 * (#2837), its posts (#2856) or the post shown (#2904) change, so a preview shown draws again only
 * for a change to them.
 */
export function ownItemContexts({
  siteNow,
  bindingsOf,
  imagesOf,
  postsNow,
  postNow,
}: OwnItemSources): () => SiteItemContext {
  let drawnFrom:
    | (SiteDrawnWith & {
        readonly posts: RenderContext["posts"];
        readonly post: ShownPost | undefined;
        readonly context: SiteItemContext;
      })
    | undefined;
  return () => {
    const { settings, media } = siteNow();
    const posts = postsNow();
    const post = postNow();
    if (
      drawnFrom?.settings !== settings ||
      drawnFrom.media !== media ||
      drawnFrom.posts !== posts ||
      drawnFrom.post !== post
    ) {
      const context = ownItemContext(bindingsOf(settings), imagesOf(media), posts, post);
      drawnFrom = { settings, media, posts, post, context };
    }
    return drawnFrom.context;
  };
}

/**
 * What a preview is drawn with (#1175, #1450): the editor's context, with sample contact details,
 * opening hours, posts and social profiles where a section shows the site's, a sample post for a
 * Blog's design to show (its tags, its address to share), and the space a picture takes and an
 * embed's empty frame where there's none yet (never the video or map, which would load from the web). What it looks like once filled in, never the site's own details, and none
 * of the canvas's hints. Addresses are reserved ones (`example.com`), and nothing in it loads
 * anything.
 */
export function previewContext(): RenderContext {
  const settings = sampleSettings();
  // The newest post, as its page would show it, with two tags.
  const newest = samplePost(t("add.sample.post1"), 11);
  const posts: SiteCollection = {
    id: "sample-blog",
    name: "",
    folder: SAMPLE_FOLDER,
    items: [newest, samplePost(t("add.sample.post2"), 10), samplePost(t("add.sample.post3"), 9)],
  };
  const tags = [t("add.sample.tag1"), t("add.sample.tag2")];
  const item: Readonly<Record<string, ItemValue>> = {
    ...newest.values,
    tags: {
      kind: "tags",
      tags: tags.map((name) => ({ name, path: tagPath(SAMPLE_FOLDER, name) })),
    },
  };
  return {
    ...EDITOR_RENDER_CONTEXT,
    setting: (key) => settings[key],
    openingHours: [
      { days: ["mon", "tue", "wed", "thu", "fri"], opens: "09:00", closes: "17:00" },
      { days: ["sat"], opens: "10:00", closes: "14:00" },
    ],
    posts: () => posts,
    socialProfiles: SAMPLE_PROFILES,
    item: (field) => item[field],
    pageAddress: exportedAddress(SAMPLE_ADDRESS, newest.path),
    // Defined, so an image not chosen yet draws the space it takes, as on the canvas: a Gallery's,
    // a logo's, a team member's photo.
    emptyImage: () => null,
    emptyEmbed: true,
    ...UNLINKED_BUTTONS,
  };
}

/** Each kind's {@link sampleNode}, by library: made once, so its drawing is kept. */
const sampleNodes = new WeakMap<ComponentLibrary, Map<string, NodeDoc>>();

/**
 * `type`'s node as a preview draws it (#1175, #1450): its defaults, with its definition's `sample`
 * over them, which shows what it holds once filled in and never goes on a page. The same object
 * each time, so its drawing is kept; none for a type `library` doesn't have.
 */
export function sampleNode(library: ComponentLibrary, type: string): NodeDoc | undefined {
  const definition = library.components[type];
  if (definition === undefined) return undefined;
  let nodes = sampleNodes.get(library);
  if (nodes === undefined) {
    nodes = new Map();
    sampleNodes.set(library, nodes);
  }
  let node = nodes.get(type);
  if (node === undefined) {
    node = {
      type,
      props: {
        ...structuredClone(definition.defaults),
        ...structuredClone(definition.sample ?? {}),
        id: "preview",
      },
    };
    nodes.set(type, node);
  }
  return node;
}
