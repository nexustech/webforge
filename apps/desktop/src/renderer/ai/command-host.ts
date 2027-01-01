import type { CommandApi, CommandHost, ConfirmPicture } from "@webforge/commands";
import { mediaItem, type SiteDoc } from "@webforge/model";
import {
  type AiRequest,
  type AiResponse,
  RESOURCE_QUERY,
  resourceQueryInputSchema,
} from "../../shared/ipc/ai.js";
import { mediaImageUrl } from "../../shared/ipc/media.js";
import { type EditorSession, textSessionOpen } from "../editor/editor-session.js";
import type { SiteWideAction, SiteWideConfirm } from "../shell/confirm-site-wide.js";
import type { PreferencesStore } from "../shell/preferences-store.js";

/**
 * The pictures a question shows (UA-8), by their thumbnails in `site`'s Media: each once, and none
 * that isn't a picture there.
 */
function shownPictures(
  site: SiteDoc,
  pictures: readonly ConfirmPicture[],
): NonNullable<SiteWideAction["pictures"]> {
  const shown = new Map<string, { readonly label: string; readonly src: string }>();
  for (const { label, mediaId } of pictures) {
    const item = mediaItem(site.media, mediaId);
    if (item?.kind !== "image") continue;
    const src = mediaImageUrl(item, "thumbnail");
    shown.set(`${label} ${src}`, { label, src });
  }
  return [...shown.values()];
}

/**
 * What AI apps' commands run against in this window (4.8): the open site's session, whose steps
 * the editor shows as its own (a removal offers Undo in a toast, D4); Design or Content mode; the
 * window's site-wide question (D7), which an AI app's change to more than one page asks; and
 * whether the site has been published, so a page an AI app renames keeps its old address (#925).
 * Its catalogue is the session's list of components as data, asked on each call (#2158).
 * `checkComponent` is the check of code an app wrote (#2169), and `linksLeft` finds the links a
 * removal leaves behind (#2873).
 */
export function commandHost(
  session: Pick<
    EditorSession,
    "history" | "edit" | "held" | "ui" | "catalogue" | "sendHeldText" | "madeUp" | "writtenCode"
  >,
  preferences: Pick<PreferencesStore, "getState">,
  siteWide: Pick<
    SiteWideConfirm,
    "confirmSiteWide" | "current" | "busy" | "answer" | "beforeUnaskedChange"
  >,
  {
    published,
    checkComponent,
    linksLeft,
  }: Pick<CommandHost, "published" | "checkComponent" | "linksLeft">,
): CommandHost {
  return {
    history: session.history,
    run(label, recipe, kind, removesPages) {
      const shown = session.ui.getState();
      if (removesPages?.includes(shown.pageId) !== true) {
        session.edit(kind, label, recipe);
        return;
      }
      // The page shown goes: the Home page is shown instead, and undo shows it again (4.11).
      const home = session.history.document.getState().homePageId;
      session.edit(kind, label, recipe, {
        selectionAfter: { ...shown, pageId: home, nodeId: null },
        apply: true,
      });
    },
    // The person's own question isn't replaced by an AI app's: asking again would cancel it. A
    // dialog changing the site live holds others' changes, so its steps are all its own (3.13a).
    editing: () => textSessionOpen(session.history) || session.held() || siteWide.busy(),
    mode: () => preferences.getState().mode,
    published,
    catalogue: session.catalogue,
    sendHeldText: session.sendHeldText,
    checkComponent,
    madeUp: session.madeUp,
    codeWritten: session.writtenCode.add,
    linksLeft,
    confirm(confirmation, signal, options) {
      const { pictures, ...asked } = confirmation;
      const action: SiteWideAction = {
        ...asked,
        // An app's change is one undo step, as any edit: the ordinary button, not red (#1445).
        destructive: false,
        // An app's question is never skipped: the person's preference is for their own changes (UA-2).
        skippable: false,
        ...(pictures === undefined
          ? {}
          : { pictures: shownPictures(session.history.document.getState(), pictures) }),
        ...(options?.offerUnasked === undefined ? {} : { allowAlways: options.offerUnasked }),
      };
      // An app working without asking (5.35, UA-2): no question, but what goes before a change to
      // every page still runs, Version History's version.
      if (options?.unasked === true) return siteWide.beforeUnaskedChange(action).then(() => true);
      const answer = siteWide.confirmSiteWide(action);
      // The asker gave up (an app's cancel, the assistant's Stop): the question closes (5.34).
      signal.addEventListener(
        "abort",
        () => {
          if (siteWide.current() === action) siteWide.answer(false);
        },
        { once: true },
      );
      return answer;
    },
  };
}

/** The content of the resource `input` names (#2158), or why there is none. */
function resourceAnswer(api: CommandApi, input: unknown): AiResponse {
  const parsed = resourceQueryInputSchema.safeParse(input);
  const text = parsed.success ? api.resource(parsed.data.uri) : undefined;
  return text === undefined
    ? { status: "not-found", message: "There is no such resource." }
    : { status: "done", data: text };
}

/**
 * `request` run by `api`: a query's answer, or a command's, on behalf of the app that asked. Its
 * asker giving up (`signal`) closes a question the command is waiting on, unanswered; `onAsking`
 * hears it ask one, which waits for its answer however long it takes (5.34). A command main says
 * works without asking is made unasked where it may be, and a paired app's question offers to let
 * it, through `letWorkUnasked`, with the app's id and name (UA-2, UA-9).
 */
export function answerRequest(
  api: CommandApi,
  request: AiRequest,
  signal?: AbortSignal,
  onAsking?: () => void,
  letWorkUnasked?: (appId: string, name: string) => void,
): Promise<AiResponse> {
  if (request.kind === "query" && request.name === RESOURCE_QUERY) {
    return Promise.resolve(resourceAnswer(api, request.input));
  }
  if (request.kind === "query") return Promise.resolve(api.query(request.name, request.input));
  const { appId } = request;
  return api.run(request.name, request.input, {
    app: request.app,
    appId,
    signal,
    onAsking,
    unasked: request.unasked === true,
    told: request.told,
    offerUnasked:
      appId === undefined || letWorkUnasked === undefined
        ? undefined
        : () => letWorkUnasked(appId, request.app),
  });
}
