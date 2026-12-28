import {
  Button,
  EditPanel,
  type EditPanelField,
  type FieldRenderers,
  FieldRenderersProvider,
  Select,
} from "@webforge/editor-ui";
import { reason, t } from "@webforge/i18n";
import { LOOK_FIELDS, type NodeDoc, type ThemeTokens } from "@webforge/model";
import {
  type ComponentLibrary,
  fieldsHiddenBy,
  partnersOf,
  shownValueOf,
  type ThemeControl,
  withSampleLinks,
} from "@webforge/site-components";
import type { TokenSetting } from "@webforge/themes";
import { sampleNode } from "../../add/index.js";
import { lookFieldsOf } from "../../clipboard/index.js";
import { specOf } from "../../editor/editing/edit-panel-fields.js";
import { provenanceOf } from "../../editor/provenance.js";
import { isOverridden, valueAt, withValueAt } from "../../editor/responsive-value.js";
import { TOKEN_CONTROLS } from "../theme-controls.js";
import type { LookDraft } from "./studio-state.js";
import { TokenRow } from "./TokenRow.js";

/** The card style's own entry: cards are list items without an Appearance group (CT-1). */
const CARD_KIND = "Card";

/** A kind Components lists: a component type and its name, or the theme's card style. */
export type Kind = { readonly type: string; readonly label: string };

/** The kinds by category, as {@link lookKinds} lists them. */
export type KindGroups = readonly { readonly category: string; readonly kinds: readonly Kind[] }[];

/**
 * The kinds with a look (3.12, CT-1): every component whose Appearance group has fields a look
 * holds, by the Add panel's categories (its sections together, as the Add panel lists them), and
 * the theme's card style.
 */
export function lookKinds(library: ComponentLibrary): KindGroups {
  const groups = new Map<string, Kind[]>();
  const add = (category: string, kind: Kind) =>
    groups.set(category, [...(groups.get(category) ?? []), kind]);
  for (const [type, def] of Object.entries(library.components)) {
    if (!lookFieldsOf(def).some((name) => (LOOK_FIELDS as readonly string[]).includes(name))) {
      continue;
    }
    add(
      def.place === "section"
        ? t("theme.components.sections")
        : (def.category ?? t("theme.components.otherElements")),
      {
        type,
        label: def.label,
      },
    );
  }
  add(t("theme.components.sections"), { type: CARD_KIND, label: t("theme.components.card") });
  return [...groups].map(([category, kinds]) => ({ category, kinds }));
}

/** Whether a look's `value` differs on Tablet or Mobile. */
const perDevice = (value: unknown) =>
  isOverridden(value, "tablet") || isOverridden(value, "mobile");

/** `type`'s look in `theme`: what it sets, by field. */
export const lookIn = (theme: ThemeTokens, type: string): Readonly<Record<string, unknown>> =>
  theme.looks?.[type] ?? {};

/** Whether `look` sets anything, so there's something to reset (#1517). */
const hasLook = (look: Readonly<Record<string, unknown>>) =>
  Object.values(look).some((value) => value !== undefined);

/** The kinds whose look in `theme` sets something (#1517): marked in {@link KindChoice}. */
export const changedKinds = (theme: ThemeTokens): ReadonlySet<string> =>
  new Set(
    Object.entries(theme.looks ?? {})
      .filter(([, look]) => look !== undefined && hasLook(look))
      .map(([type]) => type),
  );

/** Whether `type`'s definition in `library` has Theme Studio show `control` with it (#982). */
const hasControl = (library: ComponentLibrary, type: string, control: ThemeControl) =>
  library.components[type]?.themeControls?.includes(control) === true;

/**
 * The theme's tokens drawn beside a kind's look: the buttons' for a component with the buttons'
 * controls (a Button), the card style for Card.
 */
const tokensOf = (library: ComponentLibrary, type: string): readonly TokenSetting[] =>
  TOKEN_CONTROLS.filter(
    (control) =>
      (hasControl(library, type, "buttons") && control.group === "buttons") ||
      (type === CARD_KIND && control.id === "cards.style"),
  );

/** The kind `kind` names in `groups`, or the first while it names none. */
export function shownKind(groups: KindGroups, kind: string | undefined): Kind | undefined {
  const all = groups.flatMap((group) => group.kinds);
  return all.find((each) => each.type === kind) ?? all[0];
}

/**
 * The type drawn for a kind: the card style draws the section drawn for it, one with cards
 * (`themeControls`, #982).
 */
export const previewTypeOf = (library: ComponentLibrary, kind: Kind): string =>
  kind.type === CARD_KIND
    ? (Object.keys(library.components).find((type) => hasControl(library, type, "cardStyle")) ??
      kind.type)
    : kind.type;

/** Props of {@link StudioComponents}. */
type StudioComponentsProps = {
  readonly theme: ThemeTokens;
  readonly library: ComponentLibrary;
  /** The kind shown ({@link shownKind}). */
  readonly shown: Kind;
  /**
   * The run of changes in the field in use (M1), and the theme with them; the controls show them for
   * their kind.
   */
  readonly draft?: { readonly look: LookDraft; readonly theme: ThemeTokens } | undefined;
  /** Sets fields of `type`'s look in the run, by name; `undefined` takes one off. */
  readonly onChange: (
    type: string,
    item: string,
    change: Readonly<Record<string, unknown>>,
  ) => void;
  /** The field in use is left: its run of changes is written as one step (M1). */
  readonly onCommit: () => void;
  /** Sets a theme token shown beside a look: the buttons', the card style. */
  readonly onToken: (control: TokenSetting, value: unknown) => void;
  /** The colour fields' control: the theme's colours only, as a look holds (ADR 0009). */
  readonly renderers: FieldRenderers;
};

/** Props of {@link KindChoice}. */
type KindChoiceProps = {
  readonly groups: KindGroups;
  readonly shown: Kind;
  /** The kinds whose look is changed: they say so in words (#1517). */
  readonly changed: ReadonlySet<string>;
  readonly onKind: (type: string) => void;
};

/**
 * Which kind Components shows (CT-11): a list by category in Theme Studio's top bar, so no column
 * is lost to it. Typing a kind's first letters picks it. A kind whose look is changed says so, in
 * words, as a list's options can hold nothing else (#1517).
 */
export function KindChoice({ groups, shown, changed, onKind }: KindChoiceProps) {
  return (
    <Select
      aria-label={t("theme.components.kinds")}
      options={groups.map(({ category, kinds }) => ({
        group: category,
        options: kinds.map((each) => ({
          value: each.type,
          label: changed.has(each.type)
            ? t("theme.components.kindChanged", { item: each.label })
            : each.label,
        })),
      }))}
      value={shown.type}
      onChange={(event) => onKind(event.currentTarget.value)}
      className="w-auto min-w-48"
    />
  );
}

/**
 * Resets the kind shown to the theme's defaults (#1517): in the top bar beside the list of kinds,
 * so it's in view however far the settings scroll. Always there: unavailable while the look sets
 * nothing, saying why, to the keyboard too. It takes off the look only: the button tokens and card
 * style shown with it keep their own controls, and an element styled on its own keeps its style.
 */
export function ResetLook({
  shown,
  look,
  onReset,
}: {
  readonly shown: Kind;
  readonly look: Readonly<Record<string, unknown>>;
  readonly onReset: () => void;
}) {
  const changed = hasLook(look);
  return (
    <Button
      size="sm"
      variant="outline"
      // What it does, and why it's off while the look sets nothing (#2023).
      tooltip={t("theme.components.resetHelp", { item: shown.label })}
      unavailable={!changed && reason("theme.components.none", { item: shown.label })}
      onClick={onReset}
    >
      {t("theme.components.reset", { item: shown.label })}
    </Button>
  );
}

/**
 * Each kind's node as its larger preview and the sample page draw it: the Add panel's sample node
 * (its defaults and sample, #1450), with a link on each button, so the theme's buttons show as on a
 * site, not greyed as one without a link (#1256), and its text under the title on, where that has a
 * switch, so the subtitle's settings show what they change (#2947). Made once, so kept.
 */
const previewNodes = new WeakMap<ComponentLibrary, Map<string, NodeDoc>>();

/** `type`'s node in `library`, with its sample and its buttons linked, the same object each time. */
export function previewNode(library: ComponentLibrary, type: string): NodeDoc {
  let nodes = previewNodes.get(library);
  if (nodes === undefined) {
    nodes = new Map();
    previewNodes.set(library, nodes);
  }
  let node = nodes.get(type);
  if (node === undefined) {
    node = withSampleLinks(
      library,
      sampleNode(library, type) ?? { type, props: { id: "preview" } },
    );
    if (library.components[type]?.fields.showText?.kind === "toggle") {
      node = { ...node, props: { ...node.props, showText: true } };
    }
    nodes.set(type, node);
  }
  return node;
}

/**
 * What changing the look's field `name` to `value` changes in the draft: its Desktop value, and
 * the fields it sets besides there (CT-10), as the Edit panel does: a gradient's direction gives
 * the colours the look has none of.
 */
function lookChange(
  def: ComponentLibrary["components"][string] | undefined,
  look: Readonly<Record<string, unknown>>,
  name: string,
  value: unknown,
): Record<string, unknown> {
  const change: Record<string, unknown> = { [name]: withValueAt(look[name], "desktop", value) };
  if (def === undefined) return change;
  const values = Object.fromEntries(
    Object.entries({ ...def.defaults, ...look }).map(([field, stored]) => [
      field,
      valueAt(stored, "desktop"),
    ]),
  );
  for (const [partner, given] of Object.entries(partnersOf(def.fields, name, value, values))) {
    change[partner] = withValueAt(look[partner], "desktop", given);
  }
  return change;
}

/**
 * Theme Studio's Components (3.12, CT-1): the chosen kind's look, so a kind is styled without
 * selecting one on a page. A look is the Appearance group's fields, in one column with their
 * groups' headings in view (H3), beside the preview of the kind. A change applies at once, as on
 * every tab (M1): the run of changes in the field in use shows in the preview as it goes, and is
 * written as one step as the field is left, with a notice that offers Undo. A Button's look also
 * shows the theme's button tokens, and Card the card style, which stay where they are in the theme
 * and change at once (product/11, 3.12 note 5).
 */
export function StudioComponents({
  theme,
  library,
  shown,
  draft,
  onCommit,
  onChange,
  onToken,
  renderers,
}: StudioComponentsProps) {
  const def = library.components[shown.type];
  // The draft for this kind, if there is one: what its controls show.
  const drafted = draft?.look.type === shown.type ? draft : undefined;
  const shownTheme = drafted?.theme ?? theme;
  const look = lookIn(shownTheme, shown.type);
  const names =
    def === undefined
      ? []
      : lookFieldsOf(def).filter((name) => (LOOK_FIELDS as readonly string[]).includes(name));
  // A look is every section's of the kind, so it has the subtitle's settings if any can draw one: as
  // with *Text under the title* on, which is off in the defaults (#2947).
  const hidden =
    def === undefined
      ? new Set<string>()
      : fieldsHiddenBy(def, { ...def.defaults, showText: true, ...look });
  const fields = names.flatMap((name): EditPanelField[] => {
    const field = def?.fields[name];
    const spec = field === undefined ? undefined : specOf(field);
    if (field === undefined || spec === undefined || hidden.has(name)) return [];
    // A gradient's end without a colour shows the one it draws with (CT-10).
    const value = shownValueOf(field, valueAt(look[name] ?? def?.defaults[name], "desktop"));
    // Where its value comes from, in the Edit panel's words (3.12, CT-3): the look is what's set
    // here (#1517), else the theme's token where one decides it.
    const source = provenanceOf({
      name,
      label: spec.label,
      own: look[name],
      look: undefined,
      initial: def?.defaults[name],
      responsive: false,
      breakpoint: "desktop",
      type: shown.type,
      item: shown.label,
      corners: def?.themeCorners,
      classes: "",
      theme: shownTheme,
    });
    return [
      {
        ...spec,
        name,
        // The panel's one list, as the Theme tab's (2.3a).
        group: "content",
        value,
        ...(field?.optionGroup === undefined ? {} : { optionGroup: field.optionGroup }),
        ...(look[name] === undefined ? {} : { changed: true }),
        ...(source === undefined ? {} : { source: { text: source.text } }),
        // A look set per device (from a file, or CT-2's dialog): this page changes Desktop's alone.
        ...(perDevice(look[name]) ? { help: t("theme.components.perDevice") } : {}),
      },
    ];
  });
  const tokens = tokensOf(library, shown.type);
  return (
    <section aria-label={shown.label} className="flex min-w-0 flex-col gap-3 pb-2">
      <div>
        <h3 className="m-0 text-sm font-semibold">{shown.label}</h3>
        <p className="m-0 text-xs text-muted-foreground">
          {shown.type === CARD_KIND
            ? t("theme.components.cardHelp")
            : t("theme.components.help", { item: shown.label })}
        </p>
      </div>
      {tokens.length === 0 ? null : (
        <div>
          {hasControl(library, shown.type, "buttons") ? (
            <h4 className="m-0 mb-1 text-xs font-semibold">{t("theme.components.buttons")}</h4>
          ) : null}
          {tokens.map((control) => (
            <TokenRow key={control.id} control={control} theme={theme} onChange={onToken} />
          ))}
        </div>
      )}
      {fields.length === 0 ? null : (
        <FieldRenderersProvider renderers={renderers}>
          <EditPanel
            heading={t("theme.components.look", { item: shown.label })}
            kind={shown.type}
            single
            stickyHeadings
            scrolls={false}
            itemKey={shown.type}
            fields={fields}
            onChange={(name, value) =>
              onChange(shown.type, shown.label, lookChange(def, look, name, value))
            }
            onCommit={onCommit}
            // A reset is a step of its own at once, as the person sees it done (M1).
            onResetToDefault={(reset) => {
              onChange(
                shown.type,
                shown.label,
                Object.fromEntries(reset.map((name) => [name, undefined])),
              );
              onCommit();
            }}
          />
        </FieldRenderersProvider>
      )}
    </section>
  );
}
