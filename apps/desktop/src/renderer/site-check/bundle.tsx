import { ConfirmDialog, LOADING_DELAY_MS } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import type { Finding } from "@webforge/site-check";
import { useStore } from "zustand";
import { createStore, type StoreApi } from "zustand/vanilla";
import type { BundleResult } from "../../shared/ipc/site.js";
import { callMain } from "../call-main.js";
import type { EditorSession } from "../editor/editor-session.js";
import { workingNotice } from "../editor/working-notice.js";

/** What Download and bundle reaches: the person's yes, the download, and a message. */
export type BundleActions = {
  /** Asks the person first: resolves `true` if they go ahead. */
  readonly confirm: (url: string) => Promise<boolean>;
  /** Downloads the file at `url` (and the files it names) into the open site's file. */
  readonly download: (url: string) => Promise<BundleResult>;
  /** Tells the person why it didn't work. */
  readonly notify: (message: string) => void;
};

/** Kinds of file Download and bundle can keep: not a frame, a whole page from another website. */
const KEEPABLE = new Set(["script", "style", "font", "image", "media"]);

/**
 * Whether Download and bundle can fix `finding` (3.9): a file loaded from an `https://` address, in
 * Custom Code or the site's HTML or CSS, which the export can point at the copy. Not one a script
 * names (a script's addresses stay as written), and not a frame.
 */
export function canBundle(finding: Finding): boolean {
  const { place, values } = finding;
  const url = values?.url;
  return (
    typeof url === "string" &&
    !/^http:\/\//i.test(url) &&
    KEEPABLE.has(String(values?.kind)) &&
    !(place.kind === "code" && place.part === "js")
  );
}

/** `url`'s host, for the history's label; the address itself when it has none. */
function hostOf(url: string): string {
  try {
    return new URL(url.startsWith("//") ? `https:${url}` : url).host;
  } catch {
    return url;
  }
}

/**
 * Download and bundle (C8, 3.9): once the person says yes, downloads the file at `url` into the
 * open site's file, then keeps it in the site's code, one undo step, so the export loads its own
 * copy. Nothing is downloaded without the click and the yes. A file kept before for the same
 * address is replaced.
 */
export async function downloadAndBundle(
  session: Pick<EditorSession, "edit">,
  bundle: BundleActions,
  url: string,
): Promise<void> {
  if (!(await bundle.confirm(url))) return;
  // Said once it takes over a second: a large file on a slow line does.
  const done = workingNotice(t("siteCheck.bundle.working"), { after: LOADING_DELAY_MS });
  // said: siteCheck.bundle.failed.unknown
  const result: BundleResult = (await callMain(() => bundle.download(url), {
    context: "siteCheck.bundle",
  })) ?? { status: "failed", reason: "unknown" };
  done();
  if (result.status === "failed") {
    bundle.notify(t(`siteCheck.bundle.failed.${result.reason}`));
    return;
  }
  const addresses = new Set(result.files.map((file) => file.url));
  // Site Check's *Fix*: what it kept, with an Undo toast (#1164).
  session.edit(
    "props",
    t("siteCheck.history.bundled", { host: hostOf(url) }),
    (draft) => {
      const kept = (draft.code.bundled ?? []).filter((file) => !addresses.has(file.url));
      draft.code.bundled = [...kept, ...result.files];
    },
    { announce: true },
  );
}

/** The question the dialog asks, while it's open. */
type BundleQuestion = { readonly url: string; readonly answer: (yes: boolean) => void } | null;

/** The window's Download and bundle question: asked by Site Check's Fix, shown by its dialog. */
export function createBundleConfirm(): {
  readonly state: StoreApi<{ readonly question: BundleQuestion }>;
  readonly confirm: (url: string) => Promise<boolean>;
} {
  const state = createStore<{ readonly question: BundleQuestion }>(() => ({ question: null }));
  return {
    state,
    confirm: (url) => {
      state.getState().question?.answer(false);
      return new Promise((resolve) => {
        state.setState({
          question: {
            url,
            answer: (yes) => {
              state.setState({ question: null });
              resolve(yes);
            },
          },
        });
      });
    },
  };
}

/**
 * Asks before Download and bundle downloads a file (3.9): what will happen, and that the file's
 * licence is the person's to check, as it will be shared with their site.
 */
export function BundleDialog({
  state,
}: {
  readonly state: StoreApi<{ readonly question: BundleQuestion }>;
}) {
  const question = useStore(state, (current) => current.question);
  return (
    <ConfirmDialog
      open={question !== null}
      title={t("siteCheck.bundle.title")}
      description={
        <>
          <p>{t("siteCheck.bundle.description", { url: question?.url ?? "" })}</p>
          <p>{t("siteCheck.bundle.licence")}</p>
        </>
      }
      confirm={t("siteCheck.bundle.confirm")}
      cancel={t("siteCheck.bundle.cancel")}
      onConfirm={() => question?.answer(true)}
      onCancel={() => question?.answer(false)}
    />
  );
}
