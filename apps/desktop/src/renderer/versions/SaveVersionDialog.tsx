import { t } from "@webforge/i18n";
import { VERSION_NAME_MAX } from "@webforge/model";
import type { VersionActions } from "../editor/version-history.js";
import { NameDialog } from "../shell/NameDialog.js";
import { useSavedByMain } from "../shell/use-saved-by-main.js";

/**
 * Save Version… (4.6): the version's name, saved by main. It stays open until main has answered, so
 * a version that couldn't be saved is said there, with the name still typed (#3162).
 */
export function SaveVersionDialog({
  open,
  onClose,
  save,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly save: VersionActions["save"];
}) {
  const saved = useSavedByMain(open, onClose);
  return (
    <NameDialog
      open={open}
      title={t("versionHistory.saveDialog.title")}
      description={t("versionHistory.saveDialog.description")}
      label={t("versionHistory.saveDialog.name")}
      initialValue=""
      confirm={t("versionHistory.saveDialog.confirm")}
      maxLength={VERSION_NAME_MAX}
      onSubmit={(name) => saved.save(() => save(name))}
      refused={saved.refused}
      onCancel={onClose}
    />
  );
}
