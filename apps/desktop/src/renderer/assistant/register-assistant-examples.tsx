import { t } from "@webforge/i18n";
import { registerCommandDialog } from "../shell/command-dialog.js";
import { COMMAND_IDS } from "../shell/command-ids.js";
import type { CommandRegistry } from "../shell/commands.js";
import { createDialogRequest } from "../shell/dialog-request.js";
import type { WindowDialogRegistry } from "../shell/window-dialogs.js";
import { AssistantExamplesDialog } from "./AssistantExamplesDialog.js";

/**
 * Adds *Things You Can Ask* (5.21, OL-8), drawn once by the window, and *Help › Things You Can Ask
 * the Assistant…*, which opens it. `tryExample` puts a tried example in the assistant's box.
 * Returns how to open it, for the panel's link, and how to remove both.
 */
export function registerAssistantExamples(
  commands: Pick<CommandRegistry, "register">,
  dialogs: Pick<WindowDialogRegistry, "register">,
  tryExample: (text: string) => void,
): { readonly open: () => void; readonly remove: () => void } {
  const request = createDialogRequest();
  const remove = registerCommandDialog(
    { commands, windowDialogs: dialogs },
    {
      id: "assistantExamples",
      command: {
        id: COMMAND_IDS.assistantExamples,
        label: t("command.assistantExamples"),
        menu: "help",
      },
      request,
      render: ({ open, close }) => (
        <AssistantExamplesDialog
          open={open}
          onOpenChange={(next) => (next ? request.open() : close())}
          onTry={tryExample}
        />
      ),
    },
  );
  return { open: () => request.open(), remove };
}
