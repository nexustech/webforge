import { Button, cn, Swatch, useEditorLevel } from "@webforge/editor-ui";
import { plural, t } from "@webforge/i18n/components";
import type { OwnColor } from "@webforge/model";
import { oklchCss } from "@webforge/themes";
import { useId, useState } from "react";
import { AddToColours, newColourName } from "../../fields/index.js";
import type { SavingFirst } from "../../shell/SavingFirstNote.js";

/**
 * A use of a one-off, as the list shows it: where it is, in words, and whether it can be gone to:
 * not one in a shared section placed on no page, nor in a design with no posts.
 */
type ShownUse = { readonly key: string; readonly where: string; readonly canShow: boolean };

/** A one-off colour on the site (`#rrggbb`) and its uses. */
type ShownOneOff = { readonly hex: string; readonly uses: readonly ShownUse[] };

/** Props of {@link StudioOneOffColours}. */
export type StudioOneOffColoursProps = {
  /** Every one-off on the site, the most used first. */
  readonly colours: readonly ShownOneOff[];
  /** The person's colours: a new one's name can't repeat one, and the nearest is offered. */
  readonly own: readonly OwnColor[];
  /** The one of the person's colours nearest `hex`; none while they have none. */
  readonly nearest: (hex: string) => OwnColor | undefined;
  /** Makes `hex` the person's colour `name`, every use with it; false if the list is full. */
  readonly onAdd: (hex: string, name: string) => Promise<boolean>;
  /** Gives every use of `hex` the nearest of the person's colours. */
  readonly onUseNearest: (hex: string) => void;
  /** Goes to a use that can be shown on the canvas, selected. */
  readonly onShow: (hex: string, key: string) => void;
  /** Whether an add waits while Version History saves a version first, which it says (#1949). */
  readonly saving: SavingFirst;
  /** In the Theme tab (5.60), which scrolls: the list doesn't scroll itself. */
  readonly inTab?: boolean;
};

/**
 * *Colours outside your theme* (5.32, TC-4), in Theme Studio and the Theme tab: every one-off colour the site uses,
 * each with where (a use goes to its element on the canvas), *Add to Your Colours…* (as the Edit
 * panel's, TC-3) and *Use ‹name› Instead*, the nearest of the person's colours. Each is one undo
 * step across all its uses. What a one-off costs is said, not enforced: it stays the same when the
 * theme changes. Empty, it says the site uses its theme's colours only. Advanced mode names each by
 * its hex code; Simple mode, which shows no codes (UI rules §8.3, #1738), by its place in the list.
 */
export function StudioOneOffColours(props: StudioOneOffColoursProps) {
  const { colours, inTab = false } = props;
  const id = useId();
  const advanced = useEditorLevel() === "advanced";
  const [adding, setAdding] = useState<string | undefined>(undefined);
  return (
    <section
      aria-labelledby={`${id}-title`}
      className={cn("flex flex-col gap-2", !inTab && "mb-4")}
    >
      <h3 id={`${id}-title`} className="m-0 text-xs font-semibold">
        {t("theme.studio.oneOff.title")}
      </h3>
      {/* empty state: the section's hint, which reads differently once it has colours */}
      <p className="m-0 text-xs text-muted-foreground">
        {colours.length === 0 ? t("theme.studio.oneOff.none") : t("theme.studio.oneOff.about")}
      </p>
      {colours.length === 0 ? null : (
        <ul
          aria-label={t("theme.studio.oneOff.title")}
          className={cn(
            "m-0 flex list-none flex-col gap-1.5 p-0",
            !inTab && "max-h-96 overflow-y-auto",
          )}
        >
          {colours.map(({ hex, uses }, index) => {
            const nearest = props.nearest(hex);
            const name = advanced ? hex : t("ui.otherColour", { n: index + 1 });
            return (
              <li
                key={hex}
                aria-label={name}
                className="flex flex-col gap-1.5 rounded-sm border border-border p-2 text-xs"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <Swatch colour={hex} className="size-5" />
                  <span className={advanced ? "font-mono" : undefined}>{name}</span>
                  <span className="text-muted-foreground">
                    {plural("theme.studio.oneOff.uses", uses.length)}
                  </span>
                  <div className="ml-auto flex flex-wrap gap-1.5">
                    {nearest === undefined ? null : (
                      <Button
                        size="sm"
                        variant="outline"
                        // A name of the person's, in the Theme tab's narrow column too.
                        wrap
                        className="max-w-full py-0.5 text-left"
                        aria-label={
                          advanced
                            ? t("theme.studio.oneOff.nearestLabel", { hex, name: nearest.name })
                            : t("theme.studio.oneOff.nearestLabelSimple", { name: nearest.name })
                        }
                        onClick={() => props.onUseNearest(hex)}
                      >
                        <Swatch colour={oklchCss(nearest.color)} className="size-3.5" />
                        {t("theme.studio.oneOff.nearest", { name: nearest.name })}
                      </Button>
                    )}
                    <Button size="sm" variant="outline" onClick={() => setAdding(hex)}>
                      {t("theme.studio.oneOff.add")}
                    </Button>
                  </div>
                </div>
                {adding === hex ? (
                  <AddToColours
                    uses={uses.length}
                    initialName={newColourName(props.own)}
                    taken={props.own.map((each) => each.name)}
                    saving={props.saving}
                    onAdd={async (name) => {
                      const added = await props.onAdd(hex, name);
                      if (added) setAdding(undefined);
                      return added;
                    }}
                    onLater={() => setAdding(undefined)}
                  />
                ) : null}
                <ul
                  aria-label={
                    advanced
                      ? t("theme.studio.oneOff.where", { hex })
                      : t("theme.studio.oneOff.whereSimple")
                  }
                  className="m-0 flex list-none flex-col gap-0.5 p-0"
                >
                  {uses.map((use) => (
                    <li key={use.key}>
                      {use.canShow ? (
                        <button
                          type="button"
                          className="min-h-6 text-left [overflow-wrap:anywhere] hover:underline focus-visible:underline"
                          aria-label={t("theme.studio.oneOff.show", { where: use.where })}
                          onClick={() => props.onShow(hex, use.key)}
                        >
                          {use.where}
                        </button>
                      ) : (
                        <span className="inline-flex min-h-6 items-center [overflow-wrap:anywhere]">
                          {use.where}{" "}
                          <span className="ml-1 text-muted-foreground">
                            {t("theme.studio.oneOff.notShown")}
                          </span>
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
