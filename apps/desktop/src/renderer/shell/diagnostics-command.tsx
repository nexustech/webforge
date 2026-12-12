import { t } from "@webforge/i18n";
import { lazy, Suspense, useState } from "react";
import { type CommandDialogContext, registerCommandDialog } from "./command-dialog.js";
import { COMMAND_IDS } from "./command-ids.js";
import type { DiagnosticsWindowProps } from "./Diagnostics.js";

/**
 * Diagnostics' dialog, loaded the first time it opens, not with the window (#2008): its counts'
 * names read the whole component catalogue, which the start screen otherwise never loads (#896).
 */
const DiagnosticsWindow = lazy(() =>
  import("./Diagnostics.js").then((loaded) => ({ default: loaded.DiagnosticsWindow })),
);

/** Draws nothing until first opened, then the dialog, as it loads. */
function DiagnosticsWhenOpened(props: DiagnosticsWindowProps) {
  const [wanted, setWanted] = useState(props.open);
  if (props.open && !wanted) setWanted(true);
  return wanted ? (
    <Suspense fallback={null}>
      <DiagnosticsWindow {...props} />
    </Suspense>
  ) : null;
}

/**
 * Help › Diagnostics… (5.41, BD-2), which the Help menu and the command palette both list: it shows
 * the summary as main reads it each time it opens. Registered by the shell (#2007), so it's there
 * with no site open.
 */
export function registerDiagnostics(
  ctx: CommandDialogContext,
  api: DiagnosticsWindowProps["api"],
): () => void {
  return registerCommandDialog(ctx, {
    id: "diagnostics",
    command: { id: COMMAND_IDS.diagnostics, label: t("command.diagnostics"), menu: "help" },
    render: (props) => <DiagnosticsWhenOpened {...props} api={api} />,
  });
}
