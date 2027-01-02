import type { Meta, StoryObj } from "@storybook/react-vite";
import { FieldRenderersProvider } from "@webforge/editor-ui";
import { createTextEditor } from "@webforge/engine";
import type { ImageMeta, MediaId, SiteDoc } from "@webforge/model";
import { teamComponent, testImage, testNode } from "@webforge/model/testing";
import { useState } from "react";
import { within } from "storybook/test";
import { createStore } from "zustand/vanilla";
import { starterSite } from "../../../shared/starter-site.js";
import { fieldRenderers } from "../../fields/index.js";
import { imageFieldRenderer } from "../../media/index.js";
import { CODE_FOR_TEST, preferencesForTest } from "../../testing/fixtures.js";
import { dialogStory } from "../../testing/stories.js";
import { storyPreloadApi } from "../../testing/story-preload.js";
import type { EditorSession } from "../editor-session.js";
import type { ItemRequests } from "../window-services.js";
import { EditPanelHost } from "./EditPanelHost.js";

// The Edit panel on a list of the site's own component (#2942): an item's row open, with its
// picture, its link and its rich text.
const meta = { title: "Edit/Fields/List of pictures, links and text" } satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

const TEAM = teamComponent();
const ROSA = testImage("rosa", { fileName: "rosa-at-the-oven.jpg", alt: "" });

/** A picture as the field shows it: its colours, as nothing is loaded in a story. */
const drawn = ({ width, height }: ImageMeta) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#c98f5a"/><circle cx="50%" cy="45%" r="22%" fill="#f3dcc0"/></svg>`,
  )}`;

function siteWith(members: readonly object[]): SiteDoc {
  const site = starterSite();
  site.components[TEAM.id] = TEAM;
  site.media = { [ROSA.id as MediaId]: ROSA };
  site.pages[site.homePageId]?.doc.content.push(testNode(TEAM.type, "team", { members }));
  return site;
}

/** The panel with the list selected, `width` wide, and item `open`'s row open. */
function Panel({
  session,
  open,
  width,
}: {
  readonly session: EditorSession;
  readonly open: string | undefined;
  readonly width: string;
}) {
  const [renderers] = useState(() => {
    session.select("team");
    const api = storyPreloadApi();
    const imagePicks = {
      request: () => undefined,
      take: () => false,
      subscribe: () => () => undefined,
    };
    const itemToShow: ItemRequests = createStore(() => ({
      item: open === undefined ? undefined : { nodeId: "team", list: "members", id: open },
    }));
    const preferences = preferencesForTest();
    return {
      ...fieldRenderers({
        code: CODE_FOR_TEST,
        api,
        session,
        preferences,
        imagePicks,
        itemToShow,
        createTextEditor,
      }),
      image: imageFieldRenderer({
        session,
        media: api.media,
        notify: () => undefined,
        imageUrl: drawn,
      }),
    };
  });
  return (
    <FieldRenderersProvider renderers={renderers}>
      <div className={`h-[720px] bg-panel text-foreground ${width}`}>
        <EditPanelHost session={session} flush={() => undefined} />
      </div>
    </FieldRenderersProvider>
  );
}

const story = (members: readonly object[], open?: string, width = "w-80"): Story =>
  dialogStory((session) => <Panel session={session} open={open} width={width} />, {
    site: siteWith(members),
  });

const MEMBERS = [
  {
    id: "rosa",
    name: "Rosa",
    photo: { mediaId: "rosa", alt: "Rosa taking loaves out of the oven" },
    more: { kind: "url", href: "https://rosa.example/about" },
    bio: "<p>Up at <strong>four</strong> for the sourdough.</p>",
  },
  { id: "tom", name: "Tom", bio: "<p>Makes the cakes.</p>" },
  // No text: named by its number.
  { id: "new", photo: { mediaId: "rosa" } },
];

/** One row open, with all it can hold. */
export const Open: Story = story(MEMBERS, "rosa");

/** A new item: nothing chosen, linked or written yet. */
export const Empty: Story = story([{ id: "a" }], "a");

/** A long name, a long address and several paragraphs. */
export const Long: Story = story(
  [
    {
      id: "a",
      name: "Rosamund Featherstonehaugh-Cholmondeley, our head baker",
      photo: { mediaId: "rosa", alt: "Rosamund taking a tray of twelve loaves out of the oven" },
      more: {
        kind: "url",
        href: "https://featherstonehaugh-cholmondeley.example/people/rosamund/the-story-so-far",
      },
      bio: `<p>${"Up at four every morning for the sourdough. ".repeat(6)}</p><ul><li><p>Rye</p></li><li><p>Spelt</p></li></ul>`,
    },
  ],
  "a",
);

/** The panel at its narrowest. */
export const Narrowest: Story = story(MEMBERS, "rosa", "w-[220px]");

/** As many items as a list holds: Add is off. */
export const Full: Story = {
  ...story(
    Array.from({ length: 100 }, (_, index) => ({ id: `m${index}`, name: `Baker ${index}` })),
  ),
  play: async ({ canvasElement }) => {
    const add = await within(canvasElement).findByRole("button", { name: "Add Member" });
    add.scrollIntoView({ block: "end" });
  },
};
