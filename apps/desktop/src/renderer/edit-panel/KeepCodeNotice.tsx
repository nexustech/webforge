import { Button } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import type { ComponentId } from "@webforge/model";
import { useStore } from "zustand";
import type { CodeTrust } from "../editor/code-trust.js";

/**
 * Under the Edit panel's heading, for the site's own component `id` while its code isn't trusted on
 * this computer (C7, #2165): why the page shows no drawing of it, and *Keep the Code…*, for it alone.
 */
export function KeepCodeNotice({
  id,
  trust,
}: {
  readonly id: ComponentId;
  readonly trust: Pick<CodeTrust, "confirmComponent" | "untrustedComponents">;
}) {
  const untrusted = useStore(trust.untrustedComponents, (ids) => ids.has(id));
  if (!untrusted) return null;
  return (
    <div className="mx-3 mt-2 flex flex-col items-start gap-2 rounded-md border border-border bg-tabs p-2 text-xs">
      <p className="m-0">{t("componentImport.keep.notice")}</p>
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={() => void trust.confirmComponent(id)}
      >
        {t("componentImport.keep.command")}
      </Button>
    </div>
  );
}
