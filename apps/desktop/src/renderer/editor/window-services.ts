import type { SiteCodePiece, SiteDoc, SiteWeights } from "@webforge/model";
import type { ReactNode } from "react";
import type { StoreApi } from "zustand/vanilla";
import type { CanvasView as CanvasViewStore } from "../shell/canvas-view.js";
import type { SiteWideConfirm } from "../shell/confirm-site-wide.js";
import type { DialogRequest } from "../shell/dialog-request.js";
import type { PanelControls as PanelControlsApi } from "../shell/panel-commands.js";
import type { AddItem } from "./add-item.js";
import type { WindowContext } from "./areas.js";
import type { AskFirst } from "./ask-first.js";
import type { CanvasPointerHost } from "./canvas-pointer.js";
import type { CodeTrust } from "./code-trust.js";
import type { FirstTips } from "./first-tips.js";
import type { Layer } from "./layers.js";
import type { OwnDrawings as OwnDrawingsForCanvas } from "./own-drawings.js";
import type { OwnThemes as OwnThemeList } from "./own-themes.js";
import type { PublishRequests } from "./publish-requests.js";
import { defineService, type ServiceNeeds } from "./services.js";
import type { SharedSectionNaming as Naming } from "./shared-sections.js";
import type { SiteCssStatus } from "./site-css.js";
import type { VersionActions, VersionList } from "./version-history.js";

// The services the window's and the editor's areas share (#984, #2006): each provided by one area,
// listed in `uses` by the areas that use it, made once for the window before either list
// registers. The area that provides each says so beside its token.

/** A tab of Page Settings (#1443), named as Settings' sections are. */
export type PageSettingsTab = "general" | "search" | "social";

/**
 * Page Settings for the page shown, opened on a tab (#1443): where a Site Check *Fix* or a Find
 * result leads, the description's on Search engines. The command palette's *Page Settings…*
 * opens it on General.
 */
export type PageSettingsOpener = { readonly show: (tab?: PageSettingsTab) => void };

/** The window's {@link PageSettingsOpener}, which the Site area provides. */
export const PageSettings = defineService<PageSettingsOpener>("pageSettings");

/** An item of the list field `list` of the selected element `nodeId`, by its id. */
type ItemAsked = { readonly nodeId: string; readonly list: string; readonly id: string };

/** The item whose row the Edit panel is to open, until its list takes it: the last one asked for. */
export type ItemRequests = StoreApi<{ readonly item?: ItemAsked | undefined }>;

/** Where Site Check asks for the item a finding is in (#2942), which the Edit panel provides. */
export const ItemToShow = defineService<ItemRequests>("itemToShow");

/**
 * Between the panel commands and the layout that draws the panels (#2007): the layout attaches
 * what it does and says what it shows. The shell's panel commands provide it; App gives it to the
 * layout.
 */
export const PanelControls = defineService<PanelControlsApi>("panelControls");

/**
 * The year the open site was last published in (F-CM-8), `undefined` when it hasn't been: as its
 * versions record it when it opened, then each publish from this window (4.5). Publish provides it.
 */
export const PublishedYear = defineService<StoreApi<number | undefined>>("publishedYear");

/**
 * Whether the open site has a Netlify destination (4.2), for Site Settings' *Netlify Forms*: as
 * the site's file said when it opened, then as Publish lists its destinations. Publish provides it.
 */
export const OnNetlify = defineService<StoreApi<boolean>>("onNetlify");

/**
 * Version History's requests to republish a version, and Publish's word that one went live.
 * Publish provides it.
 */
export const Publishing = defineService<PublishRequests>("publishing");

/**
 * The code trust step (#649): asks before the site's code runs, and keeps what's trusted. Code
 * trust provides it.
 */
export const TrustedCode = defineService<CodeTrust>("trustedCode");

/**
 * Version History's list of the open site's versions and its actions on them (4.6): what AI apps'
 * _While you were away_ restores with (5.36). Version History provides it.
 */
export const VersionHistory = defineService<{
  readonly list: VersionList;
  readonly actions: VersionActions;
}>("versionHistory");

/** Where areas say the person has reached a first-time tip's place (OB-4, 5.4a). Onboarding provides it. */
export const TipPlaces = defineService<FirstTips>("tipPlaces");

/**
 * Whether the tour shows now, its offer or a step (OB-1): a notice as the window opens waits until
 * it doesn't, so the person is asked one thing at a time (#1740). Onboarding provides it.
 */
export const TourShowing = defineService<StoreApi<boolean>>("tourShowing");

/**
 * How many things Site Check lists to fix in the open site: *Must fix* and *Should fix*, ignored
 * ones left out, as its title-bar button counts them (#1009). The export's and Publish's reports
 * say it (#1171). Site Check provides it.
 */
export const SiteCheckToFix = defineService<StoreApi<number>>("siteCheckToFix");

/** The sizes of a build's pages on a phone (#2286). */
export type MeasuredSite = {
  readonly sizes: SiteWeights;
  /** The open site as it was built. */
  readonly site: SiteDoc;
  /** The code on its pages that the build left out, as it wasn't trusted here then. */
  readonly codeLeftOut: readonly SiteCodePiece[];
  /** When they came, as ISO 8601. */
  readonly at: string;
};

/**
 * The latest sizes of the open site's pages (#2286), `undefined` until a build gives them: an
 * export's, its own publish's or *Check Page Sizes*'. Kept while the site is open only. Never a
 * saved version's, which isn't what Site Check is about. Site Check provides it, and shows them.
 */
export const PageSizes = defineService<StoreApi<MeasuredSite | undefined>>("pageSizes");

/**
 * What the person ignored in Site Check for the open site (3.6), and how to remember a change. Site
 * Check provides it.
 */
export const SiteCheckIgnored = defineService<{
  /**
   * What's ignored now, as Site Check keeps it: what Publish counts, and the AI apps are told, leave
   * it out too (#2937).
   */
  readonly now: StoreApi<ReadonlySet<string>>;
  /**
   * Remembers `ignored` with the site; answers whether the change stands: `false` when it wasn't
   * remembered, so the site would open without it.
   */
  readonly save: (ignored: readonly string[]) => Promise<boolean>;
  /** Says a change wasn't remembered, once Site Check has put the list back as it was (#2077). */
  readonly putBack: () => void;
}>("siteCheckIgnored");

/**
 * Asks before what changes more than the page shown (D7): AI apps' changes too, and closing the
 * site. One for the window, as its dialog is. The shell provides it.
 */
export const SiteWide = defineService<SiteWideConfirm>("siteWide");

/**
 * The person's *Ask before changes that reach beyond this page* (#2543), as the questions it
 * covers read it, and their *Don't ask me again*. The shell provides it, beside {@link SiteWide}.
 */
export const AskingFirst = defineService<AskFirst>("askingFirst");

/**
 * My themes (2.23): the person's own themes, one list for the window, which the Theme tab and a
 * colour field both change (TC-3). Theme provides it.
 */
export const OwnThemes = defineService<OwnThemeList>("ownThemes");

/**
 * Whether the canvas's styles have failed for good, and its Try again (#2595), for the cover over
 * the canvas. The site CSS area provides it.
 */
export const CanvasStylesStatus = defineService<SiteCssStatus>("canvasStylesStatus");

/**
 * What the site's own components drew for the canvas (C4), whose classes the canvas's CSS is
 * compiled with. The own drawings area provides it.
 */
export const OwnDrawings = defineService<OwnDrawingsForCanvas>("ownDrawings");

/** The canvas toolbar's zoom and size readout (1.15). The shell's view commands provide it. */
export const CanvasView = defineService<CanvasViewStore>("canvasView");

/**
 * What a panel points at on the canvas: an element to outline, a drop point (SP-8, SP-10). The
 * editor connects it to the engine it mounts. The editor's canvas areas provide it.
 */
export const CanvasPointer = defineService<CanvasPointerHost>("canvasPointer");

/**
 * The sections' larger previews in the Add panel (UX-10), drawn with the site's theme: made once
 * for the window's session, so the drawings they keep outlive the areas registering again. Add
 * provides it.
 */
export const SectionPreviews = defineService<(item: AddItem) => ReactNode>("sectionPreviews");

/** An item just added to the Add panel: its type, and which of the tabs it's on. */
type NewItem = { readonly type: string; readonly place: "section" | "element" };

/**
 * Where adding one from a file says what's new in the Add panel (C7, #2165), which then shows its
 * row. Add provides it.
 */
export const NewAddItem = defineService<StoreApi<NewItem | null>>("newAddItem");

/**
 * The services the editor reads itself (#2006), listed as an area lists its own: the question
 * before what changes more than the page shown (D7), which deleting or cutting an element of the
 * shared Header or Footer asks and Undo and Redo wait for, and the canvas toolbar's readout, whose
 * edges it draws, and what the site's own components drew, which says what's left out of the website
 * as the links a step leaves behind are counted (#2873). The composition root's test checks a provider gives each.
 */
export const EDITOR_SERVICES: ServiceNeeds<WindowContext> = {
  id: "editor",
  uses: [SiteWide, CanvasView, CanvasStylesStatus, OwnDrawings],
};

/**
 * The shared-section name the editor asks for (1.29), saving one or renaming one: `open(naming)`
 * opens the dialog, which closes itself. Shared sections provide it.
 */
export const SharedSectionNamingRequest =
  defineService<DialogRequest<Naming>>("sharedSectionNaming");

/**
 * _Settings › Assistant_'s dialog, for what the editor draws to open (#3181): it closes itself. The
 * assistant's panel provides it.
 */
export const AssistantSettingsRequest = defineService<DialogRequest>("assistantSettings");

/**
 * The layer whose new name the editor asks for (F2, or the element menu's Rename): `open(layer)`
 * opens the dialog, which closes itself. The element menu provides it.
 */
export const LayerRenaming = defineService<DialogRequest<Layer>>("layerRenaming");
