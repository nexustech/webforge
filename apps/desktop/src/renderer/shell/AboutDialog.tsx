import {
  Button,
  Dialog,
  DialogCloseButton,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { createElement, useEffect, useState } from "react";
import type { AppInfo } from "../../shared/ipc-contract.js";
import { AppMark } from "./AppMark.js";
import { useCommandRegistry } from "./command-context.js";
import { registerCommandDialog } from "./command-dialog.js";
import { COMMAND_IDS } from "./command-ids.js";
import type { CommandRegistry } from "./commands.js";
import type { WindowDialogRegistry } from "./window-dialogs.js";

/** Help › About {appName}'s command, without what it runs. */
const aboutCommand = () => ({
  id: COMMAND_IDS.about,
  label: t("command.about"),
  menu: "help" as const,
});

/**
 * Help › About {appName}: the app's name and version, and Open-Source Licences (5.3), which its
 * button opens. The window's shell registers it (#2007).
 */
export function registerAbout(
  ctx: {
    readonly commands: Pick<CommandRegistry, "register" | "run">;
    readonly windowDialogs: Pick<WindowDialogRegistry, "register">;
  },
  info: AppInfo,
): () => void {
  return registerCommandDialog(ctx, {
    id: "about",
    command: aboutCommand(),
    render: ({ open, close }) =>
      createElement(AboutDialogView, {
        info,
        open,
        onOpenChange: (next) => {
          if (!next) close();
        },
        onShowLicences: () => {
          close();
          void ctx.commands.run(COMMAND_IDS.licences);
        },
      }),
  });
}

/**
 * About {appName} as the start screen draws it, registering its own command until the start
 * screen takes the shell's (#2008).
 */
export function AboutDialog({ info }: { readonly info: AppInfo }) {
  const registry = useCommandRegistry();
  const [open, setOpen] = useState(false);

  useEffect(() => registry.register({ ...aboutCommand(), run: () => setOpen(true) }), [registry]);

  return (
    <AboutDialogView
      info={info}
      open={open}
      onOpenChange={setOpen}
      onShowLicences={() => {
        setOpen(false);
        registry.run(COMMAND_IDS.licences);
      }}
    />
  );
}

/** About's dialog itself: the app's icon (#454), name and version, and its licences' button. */
export function AboutDialogView({
  info,
  open,
  onOpenChange,
  onShowLicences,
}: {
  readonly info: AppInfo;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onShowLicences: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xs">
        <DialogHeader className="items-center gap-2 text-center">
          <AppMark className="size-16" />
          <DialogTitle>{info.name}</DialogTitle>
          <DialogDescription>{t("app.version", { version: info.version })}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={onShowLicences}>
            {t("command.licences")}
          </Button>
          <DialogCloseButton />
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
