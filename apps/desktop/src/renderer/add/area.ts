import type { CanvasEngine } from "@webforge/engine";
import { createStore } from "zustand/vanilla";
import type { Area, EditorContext } from "../editor/areas.js";
import { provide } from "../editor/services.js";
import { sharedSection } from "../editor/shared-sections.js";
import { sitePostsOf } from "../editor/site-posts.js";
import {
  NewAddItem,
  SectionPreviews,
  SharedSectionNamingRequest,
  SiteWide,
  TrustedCode,
} from "../editor/window-services.js";
import { canvasImageResolver } from "../media/index.js";
import { removeSharedSection } from "../shared-sections/index.js";
import { COMMAND_IDS } from "../shell/command-ids.js";
import { followLayoutLock } from "../shell/preferences-store.js";
import { canvasSettingsContext } from "../site-settings/index.js";
import { ownItemContexts } from "./preview-samples.js";
import { type AddPanelRegistration, registerAddPanel } from "./register-add-panel.js";
import { removeOwnComponent } from "./remove-own-component.js";
import { createSectionPreviews } from "./section-preview.js";

/**
 * The Add panel (1.13), hidden in Content mode (M3), and the palette's Add commands with it
 * (2.20, B1). Registered again with each canvas engine, whose drags its items start; the floating
 * + opens its Sections, ready to add one at its place (UI1).
 */
export const addPanelArea: Area<EditorContext> = {
  id: "addPanel",
  uses: [SiteWide, SharedSectionNamingRequest, TrustedCode],
  // The sections' larger previews (UX-10), drawn with the site's theme: made once for the window's
  // session, so the drawings they keep outlive the panel registering again with each engine.
  provides: [
    provide(NewAddItem, () => createStore(() => null)),
    provide(SectionPreviews, ({ api, session }) => {
      const own = ownItemContexts({
        siteNow: () => session.history.document.getState(),
        bindingsOf: canvasSettingsContext,
        imagesOf: canvasImageResolver,
        postsNow: sitePostsOf(session),
        // Not the post shown (#2904): a card stands for the section on any page.
        postNow: () => undefined,
      });
      return createSectionPreviews({
        // The site's components when a preview is drawn (#2158).
        library: () => session.library,
        theme: () => session.history.document.getState().theme,
        sharedSection: (id) => sharedSection(session.history.document.getState(), id)?.section,
        // With no samples: a card has no line to say which details are (#2837).
        sharedContext: () => own().own.bare,
        compileCss: (request) => api.canvas.compileCss(request),
        subscribe: (listener) => session.history.document.subscribe(listener),
      });
    }),
  ],
  register: ({ session, panels, commands, preferences, engine, use }) => {
    const siteWide = use(SiteWide);
    const sectionPreviews = use(SectionPreviews);
    let locked = true;
    let registration: AddPanelRegistration | null = null;
    /** The engine the registration's items drag onto: null for none, undefined when not shown. */
    let shownWith: CanvasEngine | null | undefined;
    const update = () => {
      const canvas = locked ? undefined : (engine.current()?.engine ?? null);
      if (canvas === shownWith) return;
      registration?.remove();
      registration = null;
      shownWith = canvas;
      if (canvas === undefined) return;
      registration = registerAddPanel(panels, session, {
        flush: engine.flush,
        dragSource:
          canvas === null ? undefined : (element, type) => canvas.addDragSource(element, type),
        // Rename and Delete for shared sections, those on no page included (1.29).
        sharedActions: {
          rename: (id) => {
            const shared = sharedSection(session.history.document.getState(), id);
            if (shared !== undefined) {
              use(SharedSectionNamingRequest).open({ kind: "rename", id, suggested: shared.name });
            }
          },
          remove: (id) => removeSharedSection(session, id, siteWide),
        },
        ownActions: {
          addFromFile: () => void commands.run(COMMAND_IDS.addFromFile),
          keepCode: (id) => void use(TrustedCode).confirmComponent(id),
          remove: (id) => void removeOwnComponent(session, id, siteWide),
        },
        notKept: use(TrustedCode).untrustedComponents,
        // Its favourites and recents (1.34), which it follows without being registered again (its
        // tab and + place stay).
        preferences,
        commands,
        preview: sectionPreviews,
        postsNow: sitePostsOf(session),
      });
    };
    const stopLock = followLayoutLock(preferences, (next) => {
      locked = next;
      update();
    });
    const stopEngine = engine.whileMounted(({ engine: canvas }) => {
      update();
      const stopAdd = canvas.onAddRequest((at) => registration?.openAt(at));
      return () => {
        stopAdd();
        // Removed with its engine, not registered again without one: the next engine, or the
        // next switch of mode, registers it again.
        registration?.remove();
        registration = null;
        shownWith = undefined;
      };
    });
    const stopNew = use(NewAddItem).subscribe((added) => {
      if (added !== null) {
        registration?.show(added.type, added.place === "section" ? "sections" : "elements");
      }
    });
    return () => {
      stopNew();
      stopEngine();
      stopLock();
      registration?.remove();
      registration = null;
    };
  },
};
