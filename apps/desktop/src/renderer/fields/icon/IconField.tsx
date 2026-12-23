import { Button, type FieldRendererProps, Picker, WithTooltip } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { ICON_NAMES, iconNameOf, LucideIcon } from "@webforge/site-components";
// Search data only the picker needs, so it stays out of the site components and the export.
import tags from "lucide-static/tags.json" with { type: "json" };
import { useId, useState } from "react";

/** How many icons the picker draws at once, enough to browse: 20 rows of six. */
const ICONS_SHOWN = 120;

/** Words people search an icon by ("heart": like, love), besides its name. */
const ICON_TAGS = tags as unknown as Readonly<Record<string, readonly string[]>>;

/** The picker's items: every Lucide icon by its name in words, found by its tags too. */
const ICON_ITEMS = ICON_NAMES.map((name) => ({
  id: name,
  label: name.replaceAll("-", " "),
  keywords: Object.hasOwn(ICON_TAGS, name) ? (ICON_TAGS[name] ?? []) : [],
}));

/**
 * The Edit panel's icon field (F-ED-22): the icon chosen, a button that opens the icon picker
 * (UX-15's picker, searched by name and by what the icon shows), and one that takes it away. Each
 * choice is one change.
 */
export function IconField({
  id,
  labelId,
  disabledReason,
  value,
  onChange,
  onCommit,
}: FieldRendererProps<"icon">) {
  const [picking, setPicking] = useState(false);
  const actionId = useId();
  // By its current name, so an icon Lucide renamed shows as chosen in the picker (#831).
  const current = iconNameOf(value);

  /** One choice: the new icon, or none, then the end of the run, so it is one undo step. */
  const choose = (next: string | undefined) => {
    onChange(next);
    onCommit();
    setPicking(false);
  };

  const action =
    current === undefined
      ? t("site.icon.choose")
      : t("site.icon.change", { name: current.replaceAll("-", " ") });

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {current === undefined ? null : <LucideIcon name={current} className="size-5 shrink-0" />}
      {/* A long icon name shortens the label rather than widen the panel; a tooltip shows it whole
          while it's cut, and the accessible name keeps it whole (#1015). While the field is off,
          the button's own tooltip shows it whole, then why: one tooltip, as Radix closes one
          when another opens (#2187). */}
      <WithTooltip tooltip={disabledReason === undefined ? action : undefined} whenCut>
        <Button
          tooltip={disabledReason === undefined ? undefined : action}
          id={id}
          type="button"
          size="sm"
          variant="outline"
          place="min-w-0 max-w-full shrink"
          className="min-w-0 max-w-full shrink"
          // "Icon, Choose an icon…": the field's label, then what the button does.
          aria-labelledby={`${labelId} ${actionId}`}
          aria-haspopup="dialog"
          unavailable={disabledReason ?? false}
          onClick={() => setPicking(true)}
        >
          <span id={actionId} className="truncate">
            {action}
          </span>
        </Button>
      </WithTooltip>
      {current === undefined ? null : (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          unavailable={disabledReason ?? false}
          onClick={() => choose(undefined)}
        >
          {t("site.icon.remove")}
        </Button>
      )}
      <Picker
        open={picking}
        onOpenChange={setPicking}
        title={t("site.icon.picker.title")}
        description={t("site.icon.picker.description")}
        items={ICON_ITEMS}
        value={current ?? null}
        columns={6}
        // Drawing all of Lucide's icons at once is slow: a search finds the others.
        limit={ICONS_SHOWN}
        renderItem={(item) => <LucideIcon name={item.id} className="size-6" />}
        renderPreview={(item) => (
          <>
            <LucideIcon name={item.id} className="size-16" />
            <p className="m-0 text-xs">{item.label}</p>
          </>
        )}
        onChoose={(item) => choose(item.id)}
        emptyText={t("site.icon.picker.none")}
      />
    </div>
  );
}
