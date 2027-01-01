import type { Meta, StoryObj } from "@storybook/react-vite";
import { Toaster, toast, whenOffToasts } from "@webforge/editor-ui";
import { StoryToaster } from "@webforge/editor-ui/stories";
import { t } from "@webforge/i18n";
import type { SiteDoc } from "@webforge/model";
import { useEffect } from "react";
import { screen } from "storybook/test";
import { deletePage, setDraftPage } from "../site/index.js";
import { ownDrawingsForTest, sessionWith } from "../testing/fixtures.js";
import { LINKED, linkedSite } from "../testing/linked-site.js";
import { ASK_FIRST_OFF_DURATION_MS } from "./ask-first.js";
import { deleteSelected } from "./bulk-layers.js";
import type { EditorSession } from "./editor-session.js";
import { installStepNotices } from "./lost-links-notice.js";

/** Does `act` on {@link linkedSite}, its notices wired as the window wires them (#2873). */
function Acted({
  act,
  site = linkedSite(),
}: {
  readonly act: (session: EditorSession) => void;
  readonly site?: SiteDoc;
}) {
  // biome-ignore lint/correctness/useExhaustiveDependencies: done once, as the story opens
  useEffect(() => {
    const session = sessionWith(site);
    const stop = installStepNotices(session, ownDrawingsForTest(session), {
      show: (message, options) => toast(message, options),
      dismiss: (id) => toast.dismiss(id),
      whenOff: whenOffToasts,
    });
    act(session);
    return () => {
      stop();
      toast.dismiss();
    };
  }, []);
  return null;
}

const deletePrices = (session: EditorSession) => {
  session.select("prices");
  deleteSelected(session);
};

const LONG_NAME = "Everything you could want to know about our seasonal opening";

const meta = {
  title: "Shell/Links left behind",
  component: Toaster,
  parameters: { layout: "fullscreen" },
  args: { theme: "dark" },
} satisfies Meta<typeof Toaster>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A page one link went to made a draft: where the link is, and what lists it. */
export const OneLink: Story = {
  render: (_args, { globals }) => (
    <div className="h-60">
      <StoryToaster globals={globals} />
      <Acted act={(session) => setDraftPage(session, LINKED.winter, true)} />
    </div>
  ),
  play: async () => {
    await screen.findByText(/^1 link no longer goes/);
  },
};

/** A section linked from six places deleted: three named, the rest counted. */
export const ManyPlaces: Story = {
  render: (_args, { globals }) => (
    <div className="h-60">
      <StoryToaster globals={globals} />
      <Acted act={deletePrices} />
    </div>
  ),
  play: async () => {
    await screen.findByText(/^6 links no longer go/);
  },
};

/** After another step: the same words, with no Undo, which would take that step too. */
export const AfterAnotherStep: Story = {
  render: (_args, { globals }) => (
    <div className="h-60">
      <StoryToaster globals={globals} />
      <Acted
        act={(session) => {
          deletePrices(session);
          session.edit("text", "Edited Heading text", (draft) => {
            draft.settings.general.name = "Rise";
          });
        }}
      />
    </div>
  ),
  play: async () => {
    await screen.findByText(/^6 links no longer go/);
  },
};

/**
 * Opening in front of a notice that goes by itself, whose edge shows behind it: that one's time waits
 * until this is closed, so it can still be read (`sonner.test.tsx`).
 */
export const InFrontOfAnother: Story = {
  render: (_args, { globals }) => (
    <div className="h-60">
      <StoryToaster globals={globals} />
      <Acted
        act={(session) => {
          toast(t("confirm.askFirstOff"), { duration: ASK_FIRST_OFF_DURATION_MS });
          deletePrices(session);
        }}
      />
    </div>
  ),
  play: async () => {
    await screen.findByText(/^6 links no longer go/);
    await screen.findByText(t("confirm.askFirstOff"));
  },
};

/** A page with a 60-character name deleted, at 125% interface text: its name on two lines, Undo whole. */
export const LongNames: Story = {
  render: (_args, { globals }) => (
    <div className="h-80" style={{ zoom: 1.25 }}>
      <StoryToaster globals={globals} />
      <Acted site={withLongLinks()} act={(session) => deletePage(session, LINKED.contact)} />
    </div>
  ),
  play: async () => {
    await screen.findByText(/^5 links no longer go/);
  },
};

/** {@link linkedSite} with long page names, five links on its other pages going to the last. */
function withLongLinks(): SiteDoc {
  const site = linkedSite({ longName: `${LONG_NAME} hours` });
  for (const page of Object.values(site.pages)) {
    if (page.kind !== "page" || page.id === LINKED.contact) continue;
    page.title = `${page.title}: ${LONG_NAME}`;
  }
  return {
    ...site,
    pages: Object.fromEntries(
      Object.entries(site.pages).map(([id, page]) => [
        id,
        {
          ...page,
          doc: {
            ...page.doc,
            content: page.doc.content.map((node) =>
              node.type === "Button" && page.id !== LINKED.contact
                ? {
                    ...node,
                    props: { ...node.props, link: { kind: "page", pageId: LINKED.contact } },
                  }
                : node,
            ),
          },
        },
      ]),
    ) as SiteDoc["pages"],
  };
}
