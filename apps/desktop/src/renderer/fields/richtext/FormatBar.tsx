import { Button, Select, ToggleGroup, ToggleGroupItem, withKeys } from "@webforge/editor-ui";
import type {
  TextAlignment,
  TextEditor,
  TextEditorState,
  TextFormat,
  TextMarkName,
} from "@webforge/engine";
import { type DisabledReasonText, reason, t } from "@webforge/i18n";
import type { TextMarkRole } from "@webforge/model";
import {
  AlignCenterIcon,
  AlignLeftIcon,
  AlignRightIcon,
  BaselineIcon,
  BoldIcon,
  HighlighterIcon,
  ItalicIcon,
  LinkIcon,
  ListIcon,
  ListOrderedIcon,
  type LucideIcon,
  UnderlineIcon,
  UnlinkIcon,
} from "lucide-react";

/** A button of the bar: what it sets, its name, its icon and, for its tooltip, its key. */
type FormatButton<K extends string> = {
  readonly value: K;
  readonly label: () => string;
  readonly icon: LucideIcon;
  readonly keys?: string;
};

const STYLES: readonly FormatButton<TextFormat>[] = [
  { value: "bold", label: () => t("puck.richText.bold"), icon: BoldIcon, keys: "Mod+B" },
  { value: "italic", label: () => t("puck.richText.italic"), icon: ItalicIcon, keys: "Mod+I" },
  {
    value: "underline",
    label: () => t("puck.richText.underline"),
    icon: UnderlineIcon,
    keys: "Mod+U",
  },
];

const LISTS: readonly FormatButton<TextFormat>[] = [
  { value: "bulletList", label: () => t("puck.richText.bulletList"), icon: ListIcon },
  { value: "orderedList", label: () => t("puck.richText.numberedList"), icon: ListOrderedIcon },
];

const ALIGNMENTS: readonly FormatButton<TextAlignment>[] = [
  { value: "left", label: () => t("puck.richText.alignLeft"), icon: AlignLeftIcon },
  { value: "center", label: () => t("puck.richText.alignCentre"), icon: AlignCenterIcon },
  { value: "right", label: () => t("puck.richText.alignRight"), icon: AlignRightIcon },
];

/** Props of {@link FormatBar} and its parts. */
type BarProps = {
  /** Null for the moment before there is one. */
  readonly editor: TextEditor | null;
  readonly state: TextEditorState | null;
  /** Why the field can't be changed now, if it can't. */
  readonly off: DisabledReasonText | undefined;
};

/** Buttons that each turn a format on and off. */
function Toggles({
  buttons,
  editor,
  state,
  off,
}: BarProps & { readonly buttons: readonly FormatButton<TextFormat>[] }) {
  const on = state?.formats ?? [];
  return (
    <ToggleGroup
      type="multiple"
      value={[...on]}
      onValueChange={(next) => {
        // The one pressed is the one whose state changed.
        const pressed = buttons.find(({ value }) => next.includes(value) !== on.includes(value));
        if (pressed !== undefined) editor?.toggle(pressed.value);
      }}
    >
      {buttons.map(({ value, label, icon: Icon, keys }) => (
        <ToggleGroupItem
          key={value}
          value={value}
          aria-label={label()}
          tooltip={withKeys(label(), keys)}
          unavailable={off ?? false}
          className="px-1.5"
        >
          <Icon aria-hidden />
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

/**
 * A theme role's colour for the selected text, as `name`'s mark, or none (ST-3). Its icon tells it
 * from the other one once both are set, as both can say "Brand".
 */
function RoleSelect({ name, editor, state, off }: BarProps & { readonly name: TextMarkName }) {
  const [words, Icon] =
    name === "themeHighlight"
      ? (["highlight", HighlighterIcon] as const)
      : (["color", BaselineIcon] as const);
  return (
    <span className="flex min-w-36 flex-1 items-center gap-1">
      <Icon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
      <Select
        aria-label={t(`canvas.richText.${words}`)}
        tooltip={t(`canvas.richText.${words}`)}
        disabled={off !== undefined}
        className="w-auto min-w-0 flex-1"
        options={[
          { value: "", label: t(`canvas.richText.${words}.none`) },
          ...(editor?.offeredRoles[name] ?? []).map((role) => ({
            value: role,
            label: t(`canvas.richText.role.${role}`),
          })),
        ]}
        value={state?.roles[name] ?? ""}
        onChange={(event) => editor?.setRole(name, event.target.value as TextMarkRole | "")}
      />
    </span>
  );
}

/**
 * The format bar over a rich text field (#2853): the canvas toolbar's controls, but the assistant's
 * Rewrite…, in groups that wrap to the field's width: four rows at the narrowest. What's off stays
 * in its place, so the text under the bar never moves as the caret does.
 */
export function FormatBar({ labelId, ...bar }: BarProps & { readonly labelId: string }) {
  const { editor, state, off } = bar;
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset is a form's; this is a bar of controls for the text under it.
    <div
      role="group"
      aria-label={t("editPanel.richText.bar")}
      aria-describedby={labelId}
      className="flex flex-wrap items-center gap-1"
    >
      <Toggles buttons={STYLES} {...bar} />
      <div className="flex">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t("canvas.richText.link")}
          tooltip={withKeys(t("canvas.richText.link"), "Mod+K")}
          aria-pressed={state?.inLink === true}
          unavailable={off ?? state?.linkOff ?? false}
          onClick={() => editor?.link()}
        >
          <LinkIcon aria-hidden />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t("canvas.richText.removeLink")}
          tooltip={t("canvas.richText.removeLink")}
          unavailable={
            off ?? (state?.inLink === true ? false : reason("editPanel.richText.noLink"))
          }
          onClick={() => editor?.removeLink()}
        >
          <UnlinkIcon aria-hidden />
        </Button>
      </div>
      <RoleSelect name="themeHighlight" {...bar} />
      <RoleSelect name="themeColor" {...bar} />
      <Toggles buttons={LISTS} {...bar} />
      <ToggleGroup
        type="single"
        value={state?.alignment ?? ""}
        onValueChange={(next) => {
          // Pressed again, it stays: a paragraph is always aligned some way.
          const chosen = ALIGNMENTS.find(({ value }) => value === next);
          if (chosen !== undefined) editor?.align(chosen.value);
        }}
      >
        {ALIGNMENTS.map(({ value, label, icon: Icon }) => (
          <ToggleGroupItem
            key={value}
            value={value}
            aria-label={label()}
            tooltip={label()}
            unavailable={off ?? false}
            className="px-1.5"
          >
            <Icon aria-hidden />
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  );
}
