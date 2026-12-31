import type { Meta, StoryObj } from "@storybook/react-vite";
import { formatList, formatNames, plural, t } from "@webforge/i18n";
import { useState } from "react";
import {
  createSiteWideConfirm,
  type SiteWideAction,
  SiteWideConfirmDialog,
} from "./confirm-site-wide.js";

/** The dialog, asking `action` as soon as it shows. */
function Asking({ action }: { readonly action: SiteWideAction }) {
  const [confirm] = useState(() => {
    const created = createSiteWideConfirm({ askFirst: () => true });
    void created.confirmSiteWide(action);
    return created;
  });
  // Don't ask me again, as the window gives it (#2543): shown on a question it can skip.
  return (
    <SiteWideConfirmDialog
      confirm={confirm}
      dontAskAgain={{ label: t("confirm.dontAskAgain"), onConfirmed: () => undefined }}
    />
  );
}

const meta = {
  title: "Shell/SiteWideConfirmDialog",
  component: Asking,
} satisfies Meta<typeof Asking>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * Deleting a page the menu links to changes every page (D7). Undo brings it back, so it offers
 * Don't ask me again (#2543).
 */
export const DeletePage: Story = {
  args: {
    action: {
      action: t("pages.deleteDialog.title", { name: "Contact" }),
      description: t("pages.deleteDialog.description"),
      confirm: t("pages.deleteDialog.confirm"),
      destructive: false,
      affectedPages: 6,
      skippable: true,
    },
  },
};

/** Deleting a section made for the site, with every use of it (#2165). */
export const DeleteMadeForSite: Story = {
  args: {
    action: {
      action: plural("add.ownDelete.title", 4, { name: "Price card" }),
      description: t("add.ownDelete.description"),
      confirm: t("add.sharedDelete"),
      destructive: false,
      affectedPages: 3,
      skippable: true,
    },
  },
};

/**
 * An AI app's change to every page (D7), offering to let it work without asking (5.35, UA-9):
 * Allow, Allow and don't ask again on this site, or Cancel.
 */
export const AiAppOffersUnasked: Story = {
  args: {
    action: {
      action: "Allow Claude Desktop to Change the Theme?",
      confirm: t("ai.confirm.allow"),
      destructive: false,
      affectedPages: 6,
      skippable: false,
      allowAlways: () => undefined,
    },
  },
};

/**
 * An AI changing the code of a section made for the site that's on several pages (#2169): what it
 * means for them, and the fields that lose what they hold.
 */
export const AiChangesMadeForSite: Story = {
  args: {
    action: {
      action: t("ai.confirm.component", { app: "Claude Desktop", name: "Price card" }),
      description: [
        t("ai.confirm.componentKeep"),
        t("componentImport.replaces.losing", { fields: formatNames(["Offers", "Small print"]) }),
      ].join(" "),
      confirm: t("ai.confirm.allow"),
      destructive: false,
      affectedPages: 3,
      skippable: false,
    },
  },
};

/** Deleting an element of the shared Footer changes every page that shows it (F-ED-7). */
export const SharedFooterElement: Story = {
  args: {
    action: {
      action: t("canvas.sharedDelete.title", {
        item: "Heading",
        region: t("canvas.sharedRegion.footer"),
      }),
      confirm: t("canvas.delete"),
      destructive: false,
      affectedPages: 1,
      skippable: true,
    },
  },
};

/** The pages an AI app's long plan adds: ten named, and the rest counted. */
const addedPages = Array.from({ length: 10 }, (_, at) => `"Service ${at + 1}"`);

/**
 * An AI app's long plan (S30, #795): its payment link and Site Settings changes first, set apart,
 * then the rest, cut short. The question scrolls, and Allow and Cancel stay in view.
 */
export const LongPlan: Story = {
  args: {
    action: {
      action: t("ai.confirm.plan", { app: "Claude Desktop", title: "Add service pages" }),
      description: [
        [
          t("ai.plan.first"),
          t("ai.confirm.destination", {
            app: "Claude Desktop",
            item: "Buy button",
            field: "Payment link",
          }),
          t("ai.confirm.destinationFromTo", {
            field: "Payment link",
            from: "buy.stripe.com",
            to: "pay.example.net",
          }),
          t("ai.confirm.settings", { app: "Claude Desktop", sections: "Contact & hours" }),
          t("ai.confirm.destinationFromTo", {
            field: "Email",
            from: "hello@rapidfix.example",
            to: "orders@example.net",
          }),
        ].join(" "),
        [
          plural("ai.plan.pagesAdded", 150, {
            pages: formatList(addedPages, { more: 140 }),
          }),
          t("ai.plan.elements", { added: 300, changed: 150, moved: 0, removed: 0 }),
        ].join(" "),
        [
          t("ai.plan.asks"),
          ...Array.from({ length: 10 }, (_, at) =>
            t("ai.confirm.layout", { app: "Claude Desktop", part: `part ${at + 1}` }),
          ),
          plural("ai.plan.moreAsks", 40),
        ].join(" "),
      ].join("\n\n"),
      confirm: t("ai.confirm.allow"),
      destructive: false,
      affectedPages: 152,
      skippable: false,
    },
  },
};

/**
 * An AI app's small plan (4.12a): one page added and one moved, each said of "the page", as
 * plural() picks it for one (#1754).
 */
export const SmallPlan: Story = {
  args: {
    action: {
      action: t("ai.confirm.plan", { app: "Claude Desktop", title: "Add a contact page" }),
      description: [
        plural("ai.plan.pagesAdded", 1, { pages: t("history.namedItem", { name: "Contact" }) }),
        plural("ai.plan.pagesMoved", 1, { pages: t("history.namedItem", { name: "About us" }) }),
      ].join(" "),
      confirm: t("ai.confirm.allow"),
      destructive: false,
      affectedPages: 2,
      skippable: false,
    },
  },
};

/** Page names as a plan lists them, each in quotation marks. */
const named = (names: readonly string[]) => names.map((name) => t("history.namedItem", { name }));

/**
 * An AI app's plan that adds three pages and deletes two (#1754): each list joined as the
 * catalogue's language joins one, "“Services”, “Prices” and “Contact”", with none left out.
 */
export const FewPages: Story = {
  args: {
    action: {
      action: t("ai.confirm.plan", { app: "Claude Desktop", title: "Rework the menu" }),
      description: [
        plural("ai.plan.pagesAdded", 3, {
          pages: formatList(named(["Services", "Prices", "Contact"])),
        }),
        plural("ai.plan.pagesRemoved", 2, { pages: formatList(named(["About us", "Home"])) }),
      ].join(" "),
      confirm: t("ai.confirm.allow"),
      destructive: false,
      affectedPages: 5,
      skippable: false,
    },
  },
};

/** A picture for the stories, as an SVG with no text, so it draws the same everywhere. */
const svg = (width: number, height: number, shapes: string) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${shapes}</svg>`,
  )}`;

/** A wide logo with a see-through background, and a square icon. */
const LOGO = svg(
  240,
  80,
  '<circle cx="40" cy="40" r="32" fill="#c0392b"/><rect x="88" y="22" width="132" height="14" rx="7" fill="#2c3e50"/><rect x="88" y="46" width="96" height="10" rx="5" fill="#7f8c8d"/>',
);
const ICON = svg(
  64,
  64,
  '<rect width="64" height="64" rx="14" fill="#c0392b"/><circle cx="32" cy="32" r="14" fill="#fff"/>',
);

/**
 * An AI app setting the logo and the site's icon (UA-8): always asked, each named from and to by
 * its file name, and each new picture shown small, so the person sees what they allow.
 */
export const AiAppSetsLogo: Story = {
  args: {
    action: {
      action: t("ai.confirm.settings", {
        app: "Claude Desktop",
        sections: t("site.settings.section.general"),
      }),
      description: [
        t("ai.confirm.destinationFromTo", {
          field: t("site.settings.logo"),
          from: t("ai.confirm.noPicture"),
          to: t("ai.confirm.toPicture", { file: "rapidfix-logo.png" }),
        }),
        t("ai.confirm.destinationFromTo", {
          field: t("site.settings.icon"),
          from: t("ai.confirm.toPicture", { file: "old-icon.png" }),
          to: t("ai.confirm.toPicture", { file: "rapidfix-icon.png" }),
        }),
      ].join(" "),
      confirm: t("ai.confirm.allow"),
      destructive: false,
      affectedPages: 6,
      skippable: false,
      pictures: [
        { label: t("site.settings.logo"), src: LOGO },
        { label: t("site.settings.icon"), src: ICON },
      ],
    },
  },
};

/** One of the question's lines: a setting from what it was to what it'd be. */
const fromTo = (field: string, from: string, to: string) =>
  t("ai.confirm.destinationFromTo", { field, from, to });
const quoted = (text: string) => t("ai.confirm.quoted", { text });

/**
 * An AI app changing Site Settings (#3151): each setting on a line of its own, some long. The
 * question scrolls, and Allow and Cancel stay in view.
 */
export const AiAppChangesSettings: Story = {
  args: {
    action: {
      action: t("ai.confirm.settings", {
        app: "Claude Desktop",
        sections: formatList([
          t("site.settings.section.general"),
          t("site.settings.section.contact"),
          t("site.settings.section.search"),
        ]),
      }),
      description: [
        fromTo(t("site.settings.phone"), "01234 567890", "+44 113 496 0000"),
        fromTo(t("site.settings.language"), "English (United Kingdom)", "French"),
        fromTo(t("site.settings.name"), quoted("Rosa's Bakery"), quoted("Boulangerie Rosa")),
        fromTo(
          t("site.settings.siteDescription"),
          quoted("Bread and cakes for the whole of Leeds. ".repeat(7).trim()),
          quoted("Pains et gâteaux pour toute la ville de Lyon. ".repeat(6).trim()),
        ),
        fromTo(
          t("ai.confirm.businessKind"),
          t("site.settings.businessKind.FoodEstablishment"),
          t("site.settings.businessKind.Bakery"),
        ),
        fromTo(
          t("site.settings.address"),
          t("ai.confirm.none"),
          quoted("Le Vieux Moulin, 1 rue de la République, Lyon"),
        ),
        fromTo(
          t("site.settings.openingHours"),
          t("ai.confirm.none"),
          t("ai.confirm.hours", { days: "Mardi au jeudi", opens: "07:00", closes: "15:00" }),
        ),
        t("ai.confirm.wouldChange", { field: t("ai.confirm.geo") }),
        fromTo(t("site.settings.includeSitemap"), t("ai.confirm.yes"), t("ai.confirm.no")),
      ].join("\n"),
      confirm: t("ai.confirm.allow"),
      destructive: false,
      affectedPages: 6,
      skippable: false,
    },
  },
};
