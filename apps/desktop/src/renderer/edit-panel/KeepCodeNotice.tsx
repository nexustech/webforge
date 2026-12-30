import { Button } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import type { ComponentId } from "@webforge/model";
import { useStore } from "zustand";
import type { CodeTrust } from "../editor/code-trust.js";
import type { EditorSession } from "../editor/editor-session.js";
import { nodesShownOn } from "../editor/shared-layout.js";
import { useDocument, useUi } from "../editor/use-document.js";

type Props = {
  readonly session: EditorSession;
  readonly trust: Pick<CodeTrust, "confirmComponent" | "untrustedComponents">;
};

/**
 * Under the Edit panel's heading, for one of the site's own components whose code isn't trusted on
 * this computer (C7, #2165): why the page shows no drawing of it, and *Keep the Code…*, for it alone.
 */
export function KeepCodeNotice(props: Props) {
  const untrusted = useStore(props.trust.untrustedComponents);
  // Nothing is looked for on a site with none, which nearly every site is.
  return untrusted.size === 0 ? null : <NoticeOf {...props} untrusted={untrusted} />;
}

function NoticeOf({
  session,
  trust,
  untrusted,
}: Props & { readonly untrusted: ReadonlySet<ComponentId> }) {
  const { pageId, nodeId } = useUi(session, (ui) => ui);
  const id = useDocument(session, (site) => {
    if (nodeId === null) return undefined;
    const type = nodesShownOn(site, pageId).find((node) => node.props.id === nodeId)?.type;
    return Object.values(site.components).find((own) => own.type === type)?.id;
  });
  if (id === undefined || !untrusted.has(id)) return null;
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
