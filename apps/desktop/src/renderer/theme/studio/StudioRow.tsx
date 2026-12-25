import type { ReactNode } from "react";

/** A setting's row in Theme Studio: its name, then its control, with its help line under it. */
export function StudioRow({
  id,
  label,
  labelId,
  help,
  helpId,
  children,
}: {
  /** The setting's, as `THEME_SETTINGS` has it. */
  readonly id: string;
  /** Its name; none where its control names itself, as a checkbox does. */
  readonly label: string | null;
  readonly labelId: string;
  readonly help: string | undefined;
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
          <p id={helpId} className="mt-1 text-2xs text-muted-foreground">
            {help}
          </p>
        )}
      </div>
    </div>
  );
}
