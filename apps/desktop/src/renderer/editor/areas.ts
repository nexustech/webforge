import type { NodeDoc, Theme } from "@webforge/model";
import type { ReactNode } from "react";
import type { StoreApi } from "zustand/vanilla";
import type { SiteUiState } from "../../shared/ipc-contract.js";
import type { WebforgeApi } from "../../shared/webforge-api.js";
import type { CommandRegistry } from "../shell/commands.js";
import type { ContextualToolbarRegistry } from "../shell/contextual-toolbars.js";
import type { PanelRegistry } from "../shell/panels.js";
import type { PreferencesStore } from "../shell/preferences-store.js";
import type { StartContext } from "../shell/shell-context.js";
import type { PreviewChoices } from "./edit-previews.js";
import type { EditorOverlayRegistry } from "./editor-overlays.js";
import type { EditorSession } from "./editor-session.js";
import type { EngineHandle } from "./engine-host.js";
import type { ImagePickRequests } from "./image-picks.js";
import type { Provision, Service, Services, ServiceUse } from "./services.js";

/** An item drawn on Desktop or Mobile (3.13a), in the site's theme or in `theme` (4.10). */
export type ItemPreviews = (
  node: NodeDoc,
  device: "desktop" | "mobile",
  theme?: Theme,
) => ReactNode;

import { disposers } from "./disposers.js";
import type { SettingsRegistry } from "./settings-registry.js";
import type { CompileCanvasCss } from "./site-css.js";

/**
 * A renderer area as the editor puts it together (2.20, B1): what it registers (panels, commands,
 * toolbars, connections to the canvas) and how to remove it all again. The composition root,
 * `renderer/areas.ts`, lists the areas in the order they register.
 */
export type Area<Context, Base = WindowContext> = {
  /** A name for the area, unique in its list. */
  readonly id: string;
  /**
   * The services it makes for the other areas (#984): each made once for the window, before either
   * list registers, as `provide(PublishedYear, (ctx) => …)`, from the window's context, whichever
   * list the area is in (#2006). So an editor area's service can't reach the canvas engine, which
   * comes and goes. Their tokens are in `editor/window-services.ts`.
   */
  readonly provides?: readonly Provision<Base>[];
  /** The services it uses, through `ctx.use`: another area provides each. */
  readonly uses?: readonly Service<unknown>[];
  /** Registers the area on `ctx`; returns how to remove what it registered. */
  readonly register: (ctx: Context) => () => void;
};

/** What every area registers into, and the session and preferences it works on. */
type AreaContext = {
  /**
   * The main process, through the preload API: `window.webforge` in the app, `fakePreloadApi()` in
   * tests and `storyPreloadApi()` in stories (#668). An area reaches main only through this, never
   * through `window.webforge`.
   */
  readonly api: WebforgeApi;
  readonly session: EditorSession;
  readonly commands: CommandRegistry;
  readonly panels: PanelRegistry;
  /** The person's preferences and the editor mode, which an area follows itself. */
  readonly preferences: PreferencesStore;
};

/**
 * What the window gives the areas it registers (App): its own registries and stores, made once,
 * so its areas register once and a panel keeps what it shows (Layers' collapsed layers and filter).
 */
export type WindowContext = AreaContext &
  ServiceUse &
  // The shell's own (#2007): its way to main, commands, dialogs (Theme Studio, 2.3b) and the app's
  // name and version, which the update channel's default follows (5.2); and what the start screen
  // gives its areas too (#2008), the recent sites and how to start over with a site opened.
  StartContext & {
    /** The open site's state in this window when it opened, as main kept it (R9); none for none. */
    readonly siteUiState: SiteUiState | undefined;
    /** The parts of the window's Settings dialog (LF-12). */
    readonly settings: SettingsRegistry;
  };

/**
 * What the editor gives the areas it registers, around its canvas (Editor), with the window's
 * services through `use` (#2006).
 */
export type EditorContext = AreaContext &
  ServiceUse & {
    /** The selected element's own toolbars, in the row under the canvas toolbar (SP-4). */
    readonly toolbars: ContextualToolbarRegistry;
    /** The canvas engine, while the editor has one mounted. */
    readonly engine: EngineHandle;
    /** Compiles the site CSS for the canvas. */
    readonly compileCss: CompileCanvasCss;
    /** The edit-only previews the person turned on (UX-26), for this window. */
    readonly editPreviews: StoreApi<PreviewChoices>;
    /** The editor's own dialogs and panels, which an area's commands open. */
    readonly dialogs: EditorDialogs;
    /**
     * What an area draws over or beside the canvas (#2006): its overlays, which the editor draws
     * with the engine and the session, in the order they register.
     */
    readonly overlays: EditorOverlayRegistry;
    /** Requests to open the Edit panel's image picker, from *Edit* on an image (F-ED-25). */
    readonly imagePicks: ImagePickRequests;
  };

/**
 * The editor's own panels that an area opens: its dialogs are its areas' overlays now (#2006), with
 * what they ask for in services (`SharedSectionNamingRequest`, `LayerRenaming`).
 */
export type EditorDialogs = {
  /** Opens the Edit panel's image picker for an image element (F-ED-25). */
  readonly pickImage: (nodeId: string) => void;
};

/**
 * Registers `areas` on `ctx` in their order (2.20, B1), each with its `use` of `services`, which
 * the window made for both lists before either registers (#984, #2006); returns how to remove them
 * all, in the opposite order. Throws before any registers on a service one uses that `services`
 * doesn't hold, or one it provides that `services` wasn't made with.
 */
export function connectAreas<Context extends ServiceUse, Base>(
  areas: readonly Area<Context, Base>[],
  ctx: Omit<Context, keyof ServiceUse>,
  services: Services<Base>,
): () => void {
  services.check(areas);
  return disposers(
    ...areas.map((area) => area.register({ ...ctx, use: services.forArea(area) } as Context)),
  ).dispose;
}
