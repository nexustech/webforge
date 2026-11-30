import type { Meta, StoryObj } from "@storybook/react-vite";
import { t } from "@webforge/i18n/components";
import type { NodeDoc } from "@webforge/model";
import { userEvent } from "storybook/test";
import { SiteNodes } from "../stories/site-nodes.js";

const meta = {
  title: "Site components/Elements",
  component: SiteNodes,
} satisfies Meta<typeof SiteNodes>;
export default meta;
type Story = StoryObj<typeof meta>;

/** `content` in a Section, as elements are placed. */
const inSection = (content: readonly NodeDoc[]): readonly NodeDoc[] => [
  { type: "Section", props: { id: "section", contentWidth: "medium", content } },
];

const text: NodeDoc = {
  type: "Text",
  props: { id: "text", text: "<p>Sourdough, cakes and pastries, baked every morning.</p>" },
};

/** An image as wide as its section, then a smaller one on the left with rounded corners and a caption. */
export const Images: Story = {
  args: {
    nodes: inSection([
      { type: "Image", props: { id: "wide", image: { mediaId: "photo" } } },
      {
        type: "Image",
        props: {
          id: "small",
          image: { mediaId: "photo", alt: "Our shop window" },
          width: "small",
          alignment: "left",
          rounded: true,
          caption: "The shop on Mill Street",
        },
      },
      text,
    ]),
  },
};

/** The three button styles, each size, and the alignments. */
export const Buttons: Story = {
  args: {
    nodes: inSection(
      [
        ["primary", "small", "left"],
        ["secondary", "medium", "centre"],
        ["outline", "large", "right"],
      ].map(([style, size, alignment]) => ({
        type: "Button",
        props: {
          id: `button-${style}`,
          label: "Order a cake",
          link: { kind: "url", href: "https://example.com" },
          style,
          size,
          alignment,
        },
      })),
    ),
  },
};

/** Space between two texts, then a plain line and one with a word on it. */
export const SpacersAndDividers: Story = {
  args: {
    nodes: inSection([
      text,
      { type: "Spacer", props: { id: "spacer", height: "large" } },
      { type: "Text", props: { id: "after-spacer", text: "<p>After a large space.</p>" } },
      { type: "Divider", props: { id: "line" } },
      { type: "Text", props: { id: "after-line", text: "<p>After a line.</p>" } },
      { type: "Divider", props: { id: "or", text: "or" } },
      { type: "Text", props: { id: "after-or", text: "<p>After a line with a word.</p>" } },
    ]),
  },
};

const column = (id: string, content: readonly NodeDoc[]): NodeDoc => ({
  type: "Column",
  props: { id, content },
});
const paragraph = (id: string, text: string): NodeDoc => ({
  type: "Text",
  props: { id, text: `<p>${text}</p>` },
});

/** Two equal columns, then three with the first one wider; one under another on Mobile. */
export const Columns: Story = {
  args: {
    nodes: inSection([
      {
        type: "Columns",
        props: {
          id: "two",
          layout: { $responsive: { desktop: "equal", mobile: "stacked" } },
          columns: [
            column("a", [paragraph("a-text", "Sourdough, rye and spelt, baked overnight.")]),
            column("b", [{ type: "Image", props: { id: "b-image", image: { mediaId: "photo" } } }]),
          ],
        },
      },
      {
        type: "Columns",
        props: {
          id: "three",
          layout: { $responsive: { desktop: "wideFirst", mobile: "stacked" } },
          gap: "small",
          columns: [
            column("c", [paragraph("c-text", "The wide column: our story in a few lines.")]),
            column("d", [paragraph("d-text", "Open daily.")]),
            column("e", [paragraph("e-text", "Mill Street.")]),
          ],
        },
      },
    ]),
  },
};

/** A short text beside a tall picture, lined up at the top, in the middle and at the bottom (#1544). */
export const ColumnsLinedUp: Story = {
  args: {
    nodes: inSection(
      (["top", "middle", "bottom"] as const).map(
        (lineUp): NodeDoc => ({
          type: "Columns",
          props: {
            id: `line-up-${lineUp}`,
            layout: "equal",
            lineUp,
            columns: [
              column(`${lineUp}-text`, [
                paragraph(`${lineUp}-words`, `Lined up: ${lineUp}. Baked every morning.`),
              ]),
              column(`${lineUp}-picture`, [
                {
                  type: "Image",
                  props: { id: `${lineUp}-image`, image: { mediaId: "photo" }, shape: "portrait" },
                },
              ]),
            ],
          },
        }),
      ),
    ),
  },
};

/** `count` columns, each saying which it is, so the order they're drawn in shows. */
const numbered = (id: string, count: number) =>
  Array.from({ length: count }, (_, index) =>
    column(`${id}-${index}`, [paragraph(`${id}-${index}-text`, `Column ${index + 1} of ${count}`)]),
  );

/**
 * Last column first (#1544): on every device with each wider column, the wide one still drawn
 * first with First one wider, and on Mobile only, where a picture on the right shows above its
 * text. Tab and a screen reader go through them in their order.
 */
export const ColumnsLastFirst: Story = {
  args: {
    nodes: inSection([
      ...(
        [
          ["two-wide-first", 2, "wideFirst"],
          ["two-wide-last", 2, "wideLast"],
          ["three-wide-first", 3, "wideFirst"],
          ["three-wide-middle", 3, "wideMiddle"],
        ] as const
      ).map(
        ([id, count, layout]): NodeDoc => ({
          type: "Columns",
          props: { id, layout, lastFirst: true, columns: numbered(id, count) },
        }),
      ),
      {
        type: "Columns",
        props: {
          id: "phone-only",
          layout: { $responsive: { desktop: "equal", mobile: "stacked" } },
          lastFirst: { $responsive: { desktop: false, mobile: true } },
          columns: [
            column("phone-text", [paragraph("phone-words", "Column 1 of 2: the words.")]),
            column("phone-picture", [
              { type: "Image", props: { id: "phone-image", image: { mediaId: "photo" } } },
            ]),
          ],
        },
      },
    ]),
  },
};

/**
 * An Image of each shape (3.19), a landscape and a portrait picture side by side in Columns, each
 * cut around its focal point (a sun on the left, a tree on the right): pictures of different
 * proportions line up. Then Set height at each height.
 */
export const ImageShapes: Story = {
  args: {
    nodes: inSection(
      (
        [
          ["original"],
          ["square"],
          ["landscape"],
          ["wide"],
          ["portrait"],
          ["height", "small"],
          ["height", "medium"],
          ["height", "large"],
        ] as const
      ).map(([shape, height]) => ({
        type: "Columns",
        props: {
          id: `${shape}-${height ?? ""}`,
          columns: (["landscape", "portrait"] as const).map((picture) =>
            column(`${shape}-${height ?? ""}-${picture}`, [
              {
                type: "Image",
                props: {
                  id: `${shape}-${height ?? ""}-${picture}-image`,
                  image: { mediaId: picture },
                  width: "small",
                  shape,
                  ...(height === undefined ? {} : { height }),
                  rounded: true,
                  caption:
                    height === undefined
                      ? t(`field.imageShape.${shape}`)
                      : `${t(`field.imageShape.${shape}`)}: ${t(`field.imageHeight.${height}`)}`,
                },
              },
            ]),
          ),
        },
      })),
    ),
  },
};

/**
 * An Image that opens larger when clicked (3.20): a link to its large file around its picture, cut
 * to Wide, and its lightbox, closed until a visitor clicks it.
 */
export const ImageOpensLarger: Story = {
  args: {
    nodes: inSection([
      {
        type: "Image",
        props: {
          id: "enlarge",
          image: { mediaId: "portrait" },
          width: "medium",
          shape: "wide",
          rounded: true,
          caption: "Click to see the whole picture",
          enlarge: true,
        },
      },
    ]),
  },
};

/**
 * Images with a link (CP-9, #1541): one that goes to a web address, and one cut to Wide with
 * rounded corners and the Grow effect, its focus ring shown as the keyboard leaves it, outside the
 * picture and round at its corners.
 */
export const ImageLinked: Story = {
  args: {
    nodes: inSection([
      {
        type: "Image",
        props: {
          id: "linked",
          image: { mediaId: "photo", alt: "Our shop window" },
          width: "small",
          link: { kind: "url", href: "https://example.com" },
          caption: "Visit the shop",
        },
      },
      {
        type: "Image",
        props: {
          id: "linked-grow",
          image: { mediaId: "portrait", alt: "A birthday cake" },
          width: "medium",
          shape: "wide",
          rounded: true,
          hover: "grow",
          link: { kind: "url", href: "https://example.com/cakes" },
          enlarge: true,
        },
      },
    ]),
  },
  play: async ({ canvasElement }) => {
    // The second picture's link, focused from the keyboard: its ring shows.
    await userEvent.tab();
    await userEvent.tab();
    const focused = canvasElement.ownerDocument.activeElement;
    if (focused?.getAttribute("href") !== "https://example.com/cakes") {
      throw new Error("The linked picture didn't take the focus");
    }
  },
};

const items = ["Sourdough", "Cinnamon buns", "Birthday cakes"].map(
  (text, index): NodeDoc => ({ type: "ListItem", props: { id: `item-${index}`, text } }),
);

/** The three list styles: bullets, numbers, and no markers. */
export const Lists: Story = {
  args: {
    nodes: inSection(
      (["bullets", "numbers", "plain"] as const).map((style) => ({
        type: "List",
        props: {
          id: `list-${style}`,
          style,
          items: items.map((item) => ({
            ...item,
            props: { ...item.props, id: `${style}-${item.props.id}` },
          })),
        },
      })),
    ),
  },
};

/** Icons in each size, in the text's colour or primary; a Button with one, and a List with one for markers. */
export const Icons: Story = {
  args: {
    nodes: inSection([
      ...(["small", "medium", "large", "xlarge"] as const).map(
        (size, index): NodeDoc => ({
          type: "Icon",
          props: {
            id: `icon-${size}`,
            icon: ["phone", "mail", "map-pin", "clock"][index],
            size,
            // Text colour and primary only: the Storybook's CSS has no other theme colour
            // classes, which the export compiles from the page (see the Headings story).
            color: index % 2 === 0 ? "default" : "primary",
          },
        }),
      ),
      {
        type: "Button",
        props: {
          id: "call",
          label: "Call us",
          icon: "phone",
          link: { kind: "url", href: "https://example.com" },
        },
      },
      {
        type: "List",
        props: {
          id: "list",
          icon: "check",
          items: ["Baked every morning", "Organic flour", "Free delivery in town"].map(
            (text, index): NodeDoc => ({ type: "ListItem", props: { id: `tick-${index}`, text } }),
          ),
        },
      },
    ]),
  },
};

/**
 * Social links to every network Site Settings offer, in the text's colour; then larger, in primary
 * and centred. LinkedIn and other sites show a globe.
 */
export const SocialLinks: Story = {
  args: {
    nodes: inSection([
      { type: "SocialLinks", props: { id: "social" } },
      {
        type: "SocialLinks",
        props: { id: "social-large", size: "large", color: "primary", alignment: "centre" },
      },
    ]),
  },
};
