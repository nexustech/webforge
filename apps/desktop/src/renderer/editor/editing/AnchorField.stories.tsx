import type { Meta, StoryObj } from "@storybook/react-vite";
import { EditorLevelProvider } from "@webforge/editor-ui";
import type { PageEntry, SiteDoc } from "@webforge/model";
import { userEvent, within } from "storybook/test";
import { LINKED, linkedSite } from "../../testing/linked-site.js";
import { dialogStory } from "../../testing/stories.js";
import { EditPanelHost } from "./EditPanelHost.js";

// The Advanced tab's Anchor ID, refusing one that something else has (F-ED-11, #3225).
const meta = { title: "Edit/Anchor ID taken" } satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

const LONG_NAME = "Everything you could want to know about our seasonal opening";

/** The linked site, with an anchor `elsewhere` on *Contact*, and one in its Blog's design. */
function site(): SiteDoc {
  const made = linkedSite({ longName: LONG_NAME });
  const contact = made.pages[LINKED.contact];
  const blog = made.collections[LINKED.blog];
  if (contact === undefined || blog === undefined) throw new Error("no page or blog");
  const section = (id: string) => ({
    type: "Section",
    props: { id, advanced: { anchorId: id }, content: [] },
  });
  contact.doc.content.push(section("elsewhere"));
  blog.design.before.push(section("latest"));
  const post = structuredClone(made.pages[LINKED.winter]);
  if (post !== undefined) {
    Object.assign(post, { collection: LINKED.blog } satisfies Partial<PageEntry>);
    made.pages[LINKED.winter] = post;
  }
  return made;
}

/** The Edit panel on `nodeId`'s Advanced tab, `anchor` typed as its Anchor ID, at `zoom`. */
const typed = (nodeId: string, anchor: string, zoom = 1): Story => ({
  ...dialogStory(
    (session) => {
      if (session.ui.getState().nodeId !== nodeId) session.select(nodeId);
      return (
        <EditorLevelProvider level="advanced">
          <div className="h-[420px] w-80 bg-panel text-foreground" style={{ zoom }}>
            <EditPanelHost session={session} flush={() => undefined} />
          </div>
        </EditorLevelProvider>
      );
    },
    { site: site() },
  ),
  play: async ({ canvasElement }) => {
    const panel = within(canvasElement);
    await userEvent.click(await panel.findByRole("tab", { name: "Advanced" }));
    const field = await panel.findByLabelText("Anchor ID");
    await userEvent.clear(field);
    await userEvent.type(field, `${anchor}{Enter}`);
    await panel.findByText(/already uses this anchor/);
  },
});

/** Another element on the page shown has it. */
export const OnThisPage: Story = typed("prices", "team");

/** The Header's, which something on another page has: a long name is shown whole, at 125% text. */
export const OnAnotherPage: Story = typed("header", "elsewhere", 1.25);

/** The Header's, which something in a Blog's design has. */
export const InABlogsDesign: Story = typed("header", "latest");
