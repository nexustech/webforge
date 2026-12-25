import { HelpAmong, Select } from "@webforge/editor-ui";
import type { ThemeSetting } from "@webforge/themes";
import { type ComponentProps, Fragment, type ReactNode } from "react";
import { groupLabel } from "../theme-controls.js";

/** A setting's row in Theme Studio: its name, then its control, with its help line under it. */
export function StudioRow({
  id,
  label,
  labelId,
  help,
  among = [],
  helpId,
  children,
}: {
  /** The setting's, as `THEME_SETTINGS` has it. */
  readonly id: string;
  /** Its name; none where its control names itself, as a checkbox does. */
  readonly label: string | null;
  readonly labelId: string;
  readonly help: string | undefined;
  /** Every line its help can be, where it goes with the value: room is kept for the tallest. */
  readonly among?: readonly string[] | undefined;
  readonly helpId: string;
  readonly children: ReactNode;
}) {
  return (
    <div
      data-setting={id}
      className={`grid grid-cols-[minmax(0,12rem)_minmax(0,1fr)] gap-3 py-1 ${
        // With a help line under its control, the name stays level with the control.
        help === undefined ? "items-center" : "items-start"
      }`}
    >
      <span
        id={labelId}
        className={`text-xs text-muted-foreground ${help === undefined ? "" : "leading-7"}`}
      >
        {label}
      </span>
      <div className="min-w-0">
        {children}
        {/* Its help line, as the Theme tab's (5.46). */}
        {help === undefined ? null : (
          <div id={helpId} className="mt-1">
            <HelpAmong help={help} among={among} />
          </div>
        )}
      </div>
    </div>
  );
}

/** A {@link StudioRow}'s list of choices, named by the row and described by its help line. */
export function StudioSelect({
  labelId,
  help,
  helpId,
  ...select
}: Pick<ComponentProps<typeof Select>, "options" | "value"> & {
  readonly labelId: string;
  readonly help: string | undefined;
  readonly helpId: string;
  readonly onChange: (value: string) => void;
}) {
  return (
    <Select
      aria-labelledby={labelId}
      {...(help === undefined ? {} : { "aria-describedby": helpId })}
      className="h-7 w-44 text-xs"
      options={select.options}
      value={select.value}
      onChange={(event) => select.onChange(event.currentTarget.value)}
    />
  );
}

/** `settings` by group, each group under its heading, its settings drawn by `row`. */
export function SettingGroups<S extends ThemeSetting>({
  settings,
  row,
}: {
  readonly settings: readonly S[];
  readonly row: (setting: S) => ReactNode;
}) {
  const groups = [...new Set(settings.map(({ group }) => group))];
  return (
    <div className="flex flex-col gap-3">
      {groups.map((group) => (
        <section key={group} aria-label={groupLabel(group)}>
          <h3 className="m-0 mb-1 text-xs font-semibold">{groupLabel(group)}</h3>
          {settings
            .filter((setting) => setting.group === group)
            .map((setting) => (
              <Fragment key={setting.id}>{row(setting)}</Fragment>
            ))}
        </section>
      ))}
    </div>
  );
}
