import type { Meta, StoryObj } from "@storybook/react-vite";
import { plural, t } from "@webforge/i18n";
import { DEFAULT_EXPORT_CHOICES } from "@webforge/model";
import { useState } from "react";
import { expect, screen, within } from "storybook/test";
import { LONGEST_COMPONENT_NAME } from "../testing/fixtures.js";
import { ExportDialogs } from "./ExportDialogs.js";
import { createExportDialogs, type ExportReport } from "./export-dialogs.js";

const ACTIONS = {
  onOpen: () => undefined,
  onShowFolder: () => undefined,
  onSiteCheck: () => undefined,
};

/** The report `report` shows, as the export opens it once it's done. */
function Showing({ report }: { readonly report: ExportReport }) {
  const [dialogs] = useState(() => {
    const made = createExportDialogs();
    made.showReport(report);
    return made;
  });
  return <ExportDialogs dialogs={dialogs} actions={ACTIONS} />;
}

// Site Exported (3.3, 07): where the site went, what's worth a look, and Done, the primary, last
// (#1444), as Your Site Is Live has it.
const meta = {
  title: "Dialogs/Site Exported",
  component: Showing,
} satisfies Meta<typeof Showing>;

export default meta;
type Story = StoryObj<typeof meta>;

const REPORT: ExportReport = {
  format: "folder",
  name: "rosas-bakery",
  location: String.raw`D:\Sites\rosas-bakery`,
  summary: "Pages: 4 · Files: 23 · Size: 2.4 MB",
  issues: ["On “About us”, a link goes to a page that's been deleted."],
  more: 0,
  noWebAddress: false,
  toFix: 1,
};

/** A folder: Show the Folder and Open in Browser, then Done. */
export const Folder: Story = { args: { report: REPORT } };

/** A ZIP file: Show ZIP File, then Done. */
export const Zip: Story = {
  args: { report: { ...REPORT, format: "zip", name: "rosas-bakery.zip", issues: [], toFix: 0 } },
};

/**
 * What the Header and Footer lack, said once for the site and not for each page (#2791), with one
 * of the site's own components under the longest name it can have.
 */
export const HeaderAndFooter: Story = {
  args: {
    report: {
      ...REPORT,
      issues: [
        t("export.report.missingImageIn", { region: t("canvas.sharedRegion.header") }),
        t("export.report.itemLeftOutIn", { region: t("canvas.sharedRegion.footer") }),
        t("export.report.itemNothingShownIn", {
          region: t("canvas.sharedRegion.footer"),
          name: LONGEST_COMPONENT_NAME,
        }),
        t("export.report.itemUntrusted", { page: "About us", name: "Price card" }),
        t("export.report.itemLooseInTableIn", {
          region: t("canvas.sharedRegion.header"),
          name: LONGEST_COMPONENT_NAME,
        }),
        t("export.report.itemFaulty", { page: "About us", name: "Price list" }),
      ],
    },
  },
};

/** Many, in the smallest window: the list scrolls, not the dialog (#2937). */
export const ManyToLookAt: Story = {
  tags: ["short-window"],
  play: async () => {
    const dialog = await screen.findByRole("dialog");
    await expect(dialog.scrollHeight).toBeLessThanOrEqual(dialog.clientHeight);
    const list = within(dialog).getByRole("list").parentElement;
    await expect(list?.scrollHeight).toBeGreaterThan(list?.clientHeight ?? Infinity);
  },
  args: {
    report: {
      ...REPORT,
      issues: Array.from({ length: 12 }, () =>
        t("export.report.itemFaulty", { page: "About us", name: LONGEST_COMPONENT_NAME }),
      ),
      more: 3,
      toFix: 15,
    },
  },
};

/** What a phone downloads for each page, heaviest first (#2286), and what wasn't measured. */
export const PageSizes: Story = {
  args: {
    report: {
      ...REPORT,
      pageSizes: {
        pages: ["Our cakes", "Home", "About us", "Contact us"].map((page, at) =>
          t("export.report.pageSize", { page, size: `${640 - at * 130} KB` }),
        ),
        notMeasured: [plural("siteCheck.pageSize.untrusted", 2)],
      },
    },
  },
};

/** 50 pages and much to look at, in the smallest window: each list scrolls, not the dialog. */
export const ManyPageSizes: Story = {
  tags: ["short-window"],
  play: async () => {
    const dialog = await screen.findByRole("dialog");
    await expect(dialog.scrollHeight).toBeLessThanOrEqual(dialog.clientHeight);
    for (const list of within(dialog).getAllByRole("list")) {
      const box = list.parentElement;
      await expect(box?.scrollHeight).toBeGreaterThan(box?.clientHeight ?? Infinity);
    }
  },
  args: {
    report: {
      ...REPORT,
      issues: Array.from({ length: 12 }, () =>
        t("export.report.itemFaulty", { page: "About us", name: LONGEST_COMPONENT_NAME }),
      ),
      more: 3,
      toFix: 15,
      pageSizes: {
        pages: Array.from({ length: 50 }, (_, at) =>
          t("export.report.pageSize", { page: `Cakes made to order, ${at + 1}`, size: "640 KB" }),
        ),
        notMeasured: [
          plural("siteCheck.pageSize.untrusted", 2),
          plural("siteCheck.pageSize.leftOut", 1),
        ],
      },
    },
  },
};

/** Export Site's options when the last export's couldn't be read (#3138), in Advanced mode. */
export const ChoicesUnread: Story = {
  tags: ["short-window"],
  args: { report: REPORT },
  render: function Options() {
    const [dialogs] = useState(() => {
      const made = createExportDialogs();
      void made.chooseOptions(DEFAULT_EXPORT_CHOICES, true, true);
      return made;
    });
    return <ExportDialogs dialogs={dialogs} actions={ACTIONS} />;
  },
};
