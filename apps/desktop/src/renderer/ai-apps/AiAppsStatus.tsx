import { Button } from "@webforge/editor-ui";
import { formatList, t } from "@webforge/i18n";
import { BotIcon, ZapIcon } from "lucide-react";
import { useEffect, useState } from "react";
import type { McpApi, McpStatus } from "../../shared/ipc/mcp.js";
import { onAiAppsChanged } from "./ai-apps-changed.js";

/** How often the title bar asks whether an AI app is connected. */
export const INDICATOR_EVERY_MS = 5_000;

export type AiAppsStatusProps = {
  readonly mcp: Pick<McpApi, "status">;
  /** Opens AI apps. */
  readonly onOpen: () => void;
};

/** The apps connected, and those working without asking on the open site, by name. */
type Shown = { readonly connected: readonly string[]; readonly unasked: readonly string[] };

/** What `status` shows. */
function shownOf(status: McpStatus | undefined): Shown {
  const apps = status?.apps ?? [];
  return {
    // Anything connected that no listed app's address or extension names, too (AIA-19): the owner
    // chose to see it ("Yes, show it", #2653).
    connected: [
      ...apps.filter((app) => app.connected).map((app) => app.name),
      ...(status?.unlisted === true ? [t("aiApps.unlisted")] : []),
    ],
    // A tick lasts until it's unticked (UA-9), but with AI apps off nothing can connect, so
    // nothing works without asking: the title bar agrees with AI apps (ui-rules §8.1).
    unasked:
      status?.enabled === true ? apps.filter((app) => app.unasked).map((app) => app.name) : [],
  };
}

/**
 * The title bar's sign that an AI app is connected (F-AI-1, 4.9): nothing while none is; while one
 * is, its name, and a click opens AI apps, where it can be removed; a program no listed app names
 * shows as *Unlisted AI app* (AIA-19). While an app works without asking on the open site (UA-2,
 * UA-9), its icon and its name say so, until it's unticked. It looks every
 * {@link INDICATOR_EVERY_MS}, and again the moment AI apps closes (#1615).
 */
export function AiAppsStatus({ mcp, onOpen }: AiAppsStatusProps) {
  const [shown, setShown] = useState<Shown>({ connected: [], unasked: [] });
  useEffect(() => {
    let live = true;
    const refresh = () => {
      mcp.status().then(
        // None known (a test's fake answers nothing): nothing connected.
        (status: McpStatus | undefined) => {
          if (live) setShown(shownOf(status));
        },
        // Not known now: nothing is shown until it is.
        () => undefined,
      );
    };
    refresh();
    const timer = setInterval(refresh, INDICATOR_EVERY_MS);
    // As AI apps closes, at once: an app just connected there is named without waiting (#1615).
    const stop = onAiAppsChanged(refresh);
    return () => {
      live = false;
      clearInterval(timer);
      stop();
    };
  }, [mcp]);
  const { connected, unasked } = shown;
  if (connected.length === 0 && unasked.length === 0) return null;
  const label =
    unasked.length > 0
      ? t("aiApps.indicatorUnasked", { names: formatList(unasked) })
      : t("aiApps.indicator", { names: formatList(connected) });
  return (
    <Button variant="ghost" size="sm" aria-label={label} tooltip={label} onClick={onOpen}>
      {unasked.length > 0 ? (
        <ZapIcon className="text-warning" aria-hidden />
      ) : (
        <BotIcon className="text-primary" aria-hidden />
      )}
    </Button>
  );
}
