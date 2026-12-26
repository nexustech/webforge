import type { Area, EditorContext, WindowContext } from "../editor/areas.js";
import { createOwnDrawings } from "../editor/own-drawings.js";
import { provide } from "../editor/services.js";
import { OwnDrawings, TrustedCode } from "../editor/window-services.js";
import { siteSession } from "../storage/index.js";

/** The site's own components, drawn by main for the canvas once it has shown the site (C4). */
export const ownDrawingsArea: Area<EditorContext> = {
  id: "ownDrawings",
  provides: [
    provide(OwnDrawings, ({ api, session, use }: WindowContext) =>
      createOwnDrawings({
        draw: api.components.draw,
        session,
        sessionId: siteSession,
        onTrusted: use(TrustedCode).onTrusted,
        onSpoiled: api.components.onSpoiled,
      }),
    ),
  ],
  uses: [TrustedCode],
  register: ({ engine, use }) =>
    engine.whileMounted(({ engine: canvas }) => use(OwnDrawings).connect(canvas)),
};
