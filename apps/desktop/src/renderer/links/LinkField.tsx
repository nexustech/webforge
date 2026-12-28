import { Button, CutText, type FieldRenderer, type FieldRendererProps } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import type { SiteDoc } from "@webforge/model";
import { linkValue } from "@webforge/site-components";
import { LinkIcon } from "lucide-react";
import { useId, useState } from "react";
import type { EditorSession } from "../editor/editor-session.js";
import type { LinkFieldChange } from "../editor/link-change.js";
import { useDocument } from "../editor/use-document.js";
import { LinkDialog } from "./LinkDialog.js";
import { createLinkTargets, describeLink, type PageTarget } from "./link-targets.js";

/** Props of {@link LinkField}, besides the renderer's own. */
type LinkFieldContext = {
  /** The pages and sections a link can go to. */
  readonly targets: readonly PageTarget[];
  /** The site's Media, for links to documents. */
  readonly media: SiteDoc["media"];
  /** The site as it is now, for the dialog, which reads it as it opens. */
  readonly currentSite: () => SiteDoc;
};

/**
 * A link field in the Edit panel (F-ED-18): where the link goes in a few words, a button that opens
 * the {@link LinkDialog}, and one that removes the link. It reports a {@link LinkFieldChange}.
 */
function LinkField({
  id,
  labelId,
  value,
  onChange,
  onCommit,
  targets,
  media,
  currentSite,
}: FieldRendererProps<"link"> & LinkFieldContext) {
  // "Button link, Add link": the field's label, then what the button does (UI rules §8.3).
  const addId = useId();
  const removeId = useId();
  // The dialog, and the site as it was when it opened: it reads the site then, not as it draws.
  const [dialog, setDialog] = useState(() => ({ open: false, site: currentSite() }));
  const close = () => setDialog((shown) => ({ ...shown, open: false }));
  const link = linkValue(value);
  // A page path or address typed as text before link fields: shown as it is, until replaced.
  const text = typeof value === "string" ? value.trim() : "";
  const summary =
    link === undefined && text !== ""
      ? text
      : describeLink(link, targets, media, currentSite().collections);
  const report = (change: LinkFieldChange) => {
    onChange(change);
    onCommit();
  };

  return (
    <div className="grid gap-1.5">
      <div className="flex min-w-0 items-center gap-1.5 text-sm">
        <LinkIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
        <span id={id} className="flex min-w-0">
          <CutText text={summary} className="min-w-0" />
        </span>
      </div>
      {/* Wraps, so the two buttons never widen the panel (#1007). */}
      <div className="flex flex-wrap gap-1">
        <Button
          size="sm"
          variant="secondary"
          aria-labelledby={`${labelId} ${addId}`}
          onClick={() => setDialog({ open: true, site: currentSite() })}
        >
          <span id={addId}>
            {link === undefined && text === "" ? t("link.add") : t("link.edit")}
          </span>
        </Button>
        {(link !== undefined || text !== "") && (
          <Button
            size="sm"
            variant="ghost"
            aria-labelledby={`${labelId} ${removeId}`}
            onClick={() => report({ link: undefined })}
          >
            <span id={removeId}>{t("link.remove")}</span>
          </Button>
        )}
      </div>
      <LinkDialog
        open={dialog.open}
        link={link}
        site={dialog.site}
        targets={targets}
        onSave={(change) => {
          close();
          report(change);
        }}
        onCancel={close}
      />
    </div>
  );
}

/** The Edit panel's renderer for link fields in `session` (R11): {@link LinkField}. */
export function linkFieldRenderer({
  session,
}: {
  readonly session: EditorSession;
}): FieldRenderer<"link"> {
  const targetsOf = createLinkTargets(() => session.library);
  return function SessionLinkField(props: FieldRendererProps<"link">) {
    // What the field shows: the pages and sections it can name, and the documents (R9). Typing on
    // the canvas changes neither, so it doesn't redraw the field.
    const { targets, media } = useDocument(
      session,
      (site) => ({ targets: targetsOf(site), media: site.media }),
      (a, b) => a.media === b.media && a.targets === b.targets,
    );
    return (
      <LinkField
        {...props}
        targets={targets}
        media={media}
        currentSite={() => session.history.document.getState()}
      />
    );
  };
}
