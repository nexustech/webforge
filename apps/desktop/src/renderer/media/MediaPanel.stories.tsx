import type { Meta, StoryObj } from "@storybook/react-vite";
import { toast } from "@webforge/editor-ui";
import { StoryToaster } from "@webforge/editor-ui/stories";
import type { ImageMeta, MediaId, MediaMeta, SharedSectionId } from "@webforge/model";
import { screen, userEvent, within } from "storybook/test";
import type { ChangedImage, MediaProgress } from "../../shared/ipc/media.js";
import { askFirstForTest, sessionWith } from "../testing/fixtures.js";
import { storyPreloadApi } from "../testing/story-preload.js";
import type { Notify } from "./import-media.js";
import { MediaPanel } from "./MediaPanel.js";
import { addMedia } from "./media-commands.js";

const image = (id: string, fileName: string, width: number, height: number): ImageMeta => ({
  id: id as MediaId,
  hash: id.padEnd(64, "0"),
  name: id,
  fileName,
  kind: "image",
  mimeType: "image/jpeg",
  width,
  height,
  alt: "",
});

const ITEMS: MediaMeta[] = [
  { ...image("a1", "Shop front.jpg", 1600, 1000), alt: "The shop front on a sunny morning" },
  image("b2", "Cakes.jpg", 1200, 1200),
  image("c3", "Team.jpg", 900, 1200),
  {
    id: "d4" as MediaId,
    hash: "d4".padEnd(64, "0"),
    name: "prices",
    fileName: "Price list.pdf",
    kind: "file",
    mimeType: "application/pdf",
    size: 248_000,
  },
  {
    id: "e5" as MediaId,
    hash: "e5".padEnd(64, "0"),
    name: "opening-times",
    fileName: "Opening times.xlsx",
    kind: "file",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    size: 1_468_006,
  },
];

/** A soft gradient in place of a photo; Storybook has no `webforge-media:` scheme. */
const placeholder = (item: ImageMeta) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${item.width} ${item.height}"><defs><linearGradient id="g"><stop offset="0" stop-color="#e8a87c"/><stop offset="1" stop-color="#85cdca"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/></svg>`,
  )}`;

function sessionWithMedia(items: readonly MediaMeta[]) {
  const session = sessionWith();
  addMedia(session, items);
  return session;
}

const noImport = async () => ({ status: "canceled" }) as const;

/** The longest notice of pictures made usable (#2861): long names, and more than each list names. */
const changedTwelve: ChangedImage[] = [
  "Whole price list for the market stall, spring and summer.png",
  "Christmas order form with every cake and its price in it.png",
  "Bakery front from across the square, early on a Saturday.png",
  "Our summer menu as it looks on the board above the till.png",
  "Harvest festival notice for the window, with the new times.png",
  "Winter opening hours, the bank holidays and the two markets.png",
  "Banner for the top of the home page, wide, with the oven.webp",
  "Rye loaf close up on the wooden board, cut in half, warm.webp",
  "Logo with leaves for the shop sign, the bags and the van.webp",
  "The whole team outside the shop on the day it opened again.webp",
  "Opening day queue round the corner, taken from upstairs.webp",
  "Hot cross buns on the cooling rack before the glaze is on.webp",
].map((fileName, index) => ({
  id: `changed-${index}`,
  fileName,
  ...(index < 6 ? { size: "tall" } : { type: "image/jpeg" }),
}));

/** Nothing imported: a drop finds no files, and Media's dialog has nothing chosen. */
const noImports = {
  import: noImport,
  importFiles: async () => ({ result: { status: "canceled" }, withoutPath: [] }) as const,
  choose: noImport,
};

/**
 * Media's dialog with five files chosen, two of them in (#2748): the import never ends, so the
 * story holds the moment its notice counts them.
 */
const addingFive = {
  choose: (_sessionId: string, operationId: string) => {
    queueMicrotask(() => {
      for (const listener of listening) listener(operationId, { done: 2, total: 5 });
    });
    return new Promise<never>(() => undefined);
  },
  onImportProgress: (listener: (operationId: string, progress: MediaProgress) => void) => {
    listening.add(listener);
    return () => {
      listening.delete(listener);
    };
  },
};
const listening = new Set<(operationId: string, progress: MediaProgress) => void>();

/** What the panel says goes nowhere. */
const noNotice: Notify = () => undefined;

const meta = {
  title: "Panels/Media",
  component: MediaPanel,
  args: {
    session: sessionWithMedia(ITEMS),
    askFirst: askFirstForTest(),
    media: storyPreloadApi({ media: noImports }).media,
    notify: noNotice,
    imageUrl: placeholder,
  },
  // Panel-sized, as in the right column (240 px).
  render: (args) => (
    <div className="h-[460px] w-60 border border-border-strong bg-panel">
      <MediaPanel {...args} />
    </div>
  ),
} satisfies Meta<typeof MediaPanel>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A new site: nothing in Media yet. */
export const Empty: Story = { args: { session: sessionWithMedia([]) } };

/** Images and a PDF. */
export const WithItems: Story = {};

/** An image chosen: focal point, alt text and crop. */
export const ImageChosen: Story = {
  args: { session: sessionWithMedia(ITEMS) },
  play: ({ canvasElement }) => {
    const item = [...canvasElement.querySelectorAll("li button")].find((button) =>
      button.textContent?.includes("Shop front.jpg"),
    );
    if (!(item instanceof HTMLButtonElement)) throw new Error("No Shop front.jpg in the list");
    item.click();
  },
};

/** Chooses Shop front.jpg and asks to delete it. */
const deleteShopFront = async ({ canvasElement }: { canvasElement: HTMLElement }) => {
  const item = [...canvasElement.querySelectorAll("li button")].find((button) =>
    button.textContent?.includes("Shop front.jpg"),
  );
  if (!(item instanceof HTMLButtonElement)) throw new Error("No Shop front.jpg in the list");
  item.click();
  await userEvent.click(await within(canvasElement).findByRole("button", { name: "Delete" }));
  await within(canvasElement.ownerDocument.body).findByRole("alertdialog");
};

/**
 * Deleting an image a page uses asks first, saying where. Undo brings it back for every place, so
 * its button is the ordinary primary, not red (#1445).
 */
export const DeletingOneInUse: Story = {
  args: {
    session: (() => {
      const session = sessionWithMedia(ITEMS);
      session.edit("insert", "Added Hero", (draft) => {
        draft.pages[draft.homePageId]?.doc.content.push({
          type: "Hero",
          props: { id: "hero", title: "Fresh bread", image: { mediaId: "a1" as MediaId } },
        });
      });
      return session;
    })(),
  },
  play: deleteShopFront,
};

/**
 * Deleting an image only shared sections use, none of them on a page yet (F-ED-23): the question
 * names them as a list, joined as the language joins one (#1754).
 */
export const DeletingOneInSharedSections: Story = {
  args: {
    session: (() => {
      const session = sessionWithMedia(ITEMS);
      session.edit("insert", "Added shared sections", (draft) => {
        for (const [id, name] of [
          ["offer", "Weekly offer"],
          ["hours", "Opening hours"],
          ["visit", "Visit us"],
        ] as const) {
          draft.sharedSections[id as SharedSectionId] = {
            id: id as SharedSectionId,
            name,
            section: {
              type: "Hero",
              props: { id: `hero-${id}`, title: name, image: { mediaId: "a1" as MediaId } },
            },
          };
        }
      });
      return session;
    })(),
  },
  play: deleteShopFront,
};

/** The panel with its notices: `StoryToaster` mounts the `Toaster` as `App.tsx` does. */
const withNotices: NonNullable<Story["render"]> = (args, { globals }) => (
  <>
    <div className="h-[460px] w-60 border border-border-strong bg-panel">
      <MediaPanel {...args} />
    </div>
    <StoryToaster globals={globals} />
  </>
);

/**
 * Files chosen with *Add Images or Files…* coming in (#2748): after the editor's one delay the
 * notice counts them, with Cancel, and *Add Images or Files…* and *Replace…* are off until they're
 * in, saying why, as its tooltip shows.
 */
export const Adding: Story = {
  tags: ["short-window"],
  args: {
    session: sessionWithMedia(ITEMS),
    media: storyPreloadApi({ media: { ...noImports, ...addingFive } }).media,
  },
  render: withNotices,

  play: async ({ canvasElement }) => {
    const panel = within(canvasElement);
    await userEvent.click(await panel.findByRole("button", { name: "Shop front.jpg" }));
    const add = panel.getByRole("button", { name: "Add Images or Files…" });
    await userEvent.click(add);
    await screen.findByText("2 of 5 added", {}, { timeout: 5_000 });
    // Pointed at, it says what it does, then why it's off.
    await userEvent.hover(add);
    // Its text is twice in the page: shown, and for a screen reader.
    await screen.findAllByText(/Adding to Media: wait for it to finish/, {}, { timeout: 5_000 });
  },
};

/**
 * Pictures a site can't use as they were, made usable as they were added (#2861): one notice for
 * them all, here at its longest. It stays for the screenshot, where the app's goes after 10 seconds.
 */
export const PicturesChanged: Story = {
  tags: ["short-window"],
  args: {
    media: storyPreloadApi({
      media: {
        ...noImports,
        choose: async () => ({
          status: "imported",
          items: [image("changed", "Whole price list.png", 524, 16_375)],
          rejected: [],
          changed: changedTwelve,
        }),
      },
    }).media,
    notify: (message) => toast(message, { duration: Number.POSITIVE_INFINITY }),
  },
  render: withNotices,
  play: async ({ canvasElement }) => {
    await userEvent.click(
      await within(canvasElement).findByRole("button", { name: "Add Images or Files…" }),
    );
    await screen.findByText(/^12 images were changed/);
  },
};
