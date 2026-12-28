import { t } from "@webforge/i18n";
import { ChevronRightIcon } from "lucide-react";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { cn } from "../../lib/cn.js";
import { BoxField } from "../edit/box-field.js";
import { ChoiceField } from "../edit/choice-field.js";
import { drawField, useFieldRenderers } from "../edit/field-context.js";
import {
  type FieldKind,
  type FieldRendererProps,
  type FieldRenderers,
  fieldOff,
  type ListChange,
} from "../edit/field-spec.js";
import { ListField } from "../edit/list-field.js";
import { PLAIN_RENDERERS } from "../edit/plain-renderers.js";
import { Button } from "../ui/button.js";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../ui/tabs.js";
import { ErrorText, Field } from "./form.js";
import {
  ActionField,
  CheckField,
  ImageChoiceField,
  MultiChoiceField,
  NumberField,
  TimeField,
} from "./form-fields.js";
import type { FormField, FormValues } from "./form-spec.js";
import {
  concerns,
  type FormState,
  issueOf,
  itemIssuesOf,
  itemOwnIssuesOf,
  itemsOf,
  optionalOf,
  unplacedIssues,
} from "./use-form.js";

/** The Edit panel's renderers a form starts from; the app's own (link, image, colour) go over them. */
const PANEL_RENDERERS: FieldRenderers = {
  ...PLAIN_RENDERERS,
  // The Edit panel's lists, in Site Settings too (PH2-13).
  list: ListField,
  box: BoxField,
};

/**
 * What a form draws its own way, over any renderers around it: a checkbox for an on/off field, as
 * dialogs have, and the form-only kinds. A dialog opened from the Edit panel (the link dialog) is
 * inside the panel's renderers, whose on/off field is a switch (#391).
 */
const FORM_OWN: FieldRenderers = {
  toggle: CheckField,
  number: NumberField,
  time: TimeField,
  multiChoice: MultiChoiceField,
  imageChoice: ImageChoiceField,
  choice: ChoiceField,
  action: ActionField,
};

/** The fold of a form with no tabs, in place of a tab's group. */
const UNGROUPED = "form";

/** The **More Options** a folded field is under: its tab's, or the form's. */
const foldOf = (field: FormField) => field.group ?? UNGROUPED;

/** Classes of a control `width` wide. */
const WIDTH = { sm: "w-32", md: "w-64 max-w-full", full: "" } as const;

/** Props of {@link Form}. */
export type FormProps<V extends FormValues, Out> = {
  /** The form, from {@link useForm}. */
  readonly form: FormState<V, Out>;
  /** What its tabs are, for screen readers ("Site Settings sections"); with groups only. */
  readonly groupsLabel?: string;
  /** The tab it opens on; its first when left out. */
  readonly initialGroup?: string;
  /** Drawn at the top of a group's tab, at its end: a **?** for that section (5.4b). */
  readonly groupHelp?: (group: string) => ReactNode;
};

/**
 * A form's fields (2.21, B3), drawn by the field renderers as the Edit panel draws its own, each
 * with its label above it, then its problem and help (R10's `Field`), in one column (UR-4, #1757);
 * a field that may be left empty marked so. On tabs if the form has groups. Problems no
 * field shows are listed above the fields. After a failed Save it shows the first tab with one.
 * Fields marked `more` are folded under **More Options** after the others, which a problem in one
 * of them opens (#1172).
 */
export function Form<V extends FormValues, Out>({
  form,
  groupsLabel,
  initialGroup,
  groupHelp,
}: FormProps<V, Out>) {
  const renderers: FieldRenderers = { ...PANEL_RENDERERS, ...useFieldRenderers(), ...FORM_OWN };
  const navId = useId();
  const { fields, issues } = form;
  const groups = form.spec.groups ?? [];
  const [tab, setTab] = useState(initialGroup ?? groups[0]?.id ?? "");
  const [seen, setSeen] = useState(form.attempts);
  // Each tab's **More Options** opens on its own: the tabs open, by their groups ("form" untabbed).
  const [opened, setOpened] = useState<ReadonlySet<string>>(() =>
    form.spec.moreOpen?.(form.values) === true
      ? new Set(fields.filter((field) => field.more === true).map(foldOf))
      : new Set(),
  );
  const open = (keys: readonly string[]) =>
    setOpened((previous) => new Set([...previous, ...keys]));
  // A field `show` asked for, to focus once it is drawn.
  const [showing, setShowing] = useState<string | undefined>();
  const moreId = useId();
  const hasIssue = (group: string) =>
    fields.some((field) => field.group === group && issues.some((issue) => concerns(field, issue)));
  if (seen !== form.attempts) {
    setSeen(form.attempts);
    const first = groups.find((group) => hasIssue(group.id));
    if (first !== undefined && !hasIssue(tab)) setTab(first.id);
    // A problem in a folded field: open its tab's **More Options**, so it shows and takes the focus.
    const folded = fields.filter(
      (field) => field.more === true && issues.some((issue) => concerns(field, issue)),
    );
    if (folded.length > 0) open(folded.map(foldOf));
  }

  /** Shows field `name`: its tab, its **More Options** opened, and the focus on it (#1172). */
  const show = (name: string) => {
    const field = fields.find((each) => each.name === name);
    if (field === undefined) return;
    if (field.group !== undefined) setTab(field.group);
    if (field.more === true) open([foldOf(field)]);
    setShowing(name);
  };

  /** A group's **?**, at its tab's top end, if it has one. */
  const helpOf = (group: string) => {
    const help = groupHelp?.(group);
    return help === undefined || help === null ? null : (
      <div className="float-right -mt-1 ml-2">{help}</div>
    );
  };
  // After a Save or a check that failed, the first field with a problem has the focus, so the
  // person starts there (#1014). A frame later: a tab just chosen for it draws its fields after
  // this render.
  const root = useRef<HTMLDivElement>(null);
  const { attempts } = form;
  useEffect(() => {
    if (attempts === 0) return undefined;
    const frame = requestAnimationFrame(() => {
      // The first in the form's order: a field at fault, or the row of a list's item at fault as a
      // whole, which no field of it shows (#2629).
      const marked = root.current?.querySelector<HTMLElement>(
        '[aria-invalid="true"], [data-item-problem]',
      );
      // With none marked, the first problem shown where nothing can be focused is where the person
      // looks: those no field shows (#2612), or a list's own (#2617).
      if (marked) marked.focus();
      else
        root.current
          ?.querySelector("[data-form-problems], [data-field-problem]")
          ?.scrollIntoView?.({ block: "nearest" });
    });
    return () => cancelAnimationFrame(frame);
  }, [attempts]);
  useEffect(() => {
    if (showing === undefined) return undefined;
    // A frame later, as above: the fold or the tab just opened draws the field after this render.
    const frame = requestAnimationFrame(() => {
      root.current
        ?.querySelector(`[data-field="${showing}"]`)
        ?.querySelector<HTMLElement>("input, select, textarea, button")
        ?.focus();
      setShowing(undefined);
    });
    return () => cancelAnimationFrame(frame);
  }, [showing]);

  const after = form.spec.after?.(form.values, { validate: form.validate, show }) ?? {};
  const leave = useLeaveAfterPress(form.leave);
  const leaveItem = useLeaveAfterPress((left: ItemFieldLeft) =>
    form.leaveItem(left.list, left.id, left.name),
  );
  // The fields whose problem the person has been back to. A field's problem is read out as it
  // shows, as the field is left (#1756), so a screen reader hears it on the way to the next field:
  // its own `aria-invalid` and description are read only once the focus comes back. From then on
  // it's quiet, so its changes aren't read out key by key, and so it is after a Save, whose footer
  // says what to fix and focuses the first. Not before: a screen reader can take a while to read
  // out what has just appeared.
  const [quiet, setQuiet] = useState<ReadonlySet<string>>(() => new Set());
  // Whether each field may be left empty, found once, from the values it was first drawn with: a
  // field's mark doesn't come and go as the person types elsewhere.
  const [optional, setOptional] = useState<ReadonlyMap<string, boolean>>(() => new Map());
  const unmarked = fields.filter((field) => !optional.has(field.name));
  if (unmarked.length > 0) {
    setOptional(
      new Map([
        ...optional,
        ...unmarked.map(
          (field) =>
            [field.name, optionalOf(form.spec, form.values, field, form.problems)] as const,
        ),
      ]),
    );
  }
  const row = (field: FormField) => {
    const items = field.kind === "list" ? itemsOf(form.values[field.name]) : [];
    return (
      <FormFieldRow
        key={field.name}
        field={field}
        value={form.values[field.name]}
        error={issueOf(field, issues)}
        reserveError={form.spec.reserveErrorRoom === true && field.kind !== "toggle"}
        {...(field.kind === "list"
          ? {
              itemErrors: itemIssuesOf(field, items, issues),
              itemOwnErrors: itemOwnIssuesOf(field, items, issues),
              problemsRevealed: form.attempts,
            }
          : {})}
        renderers={renderers}
        // As the field says now, where it says: that can follow other fields. Else as first found.
        // Never while it's disabled.
        optional={field.disabled !== true && (field.optional ?? optional.get(field.name) === true)}
        onChange={(value) => {
          form.change(field.name, value);
          if (!TYPED[field.kind as FieldKind]) form.leave(field.name);
          // An item's field chosen whole, as a plain one's is, counts as left at once (#2617).
          if (field.kind === "list") {
            const edit = value as ListChange;
            const sub =
              edit.type === "edit"
                ? field.itemFields.find((each) => each.name === edit.name)
                : undefined;
            if (edit.type === "edit" && sub !== undefined && !TYPED[sub.kind as FieldKind]) {
              form.leaveItem(field.name, edit.id, edit.name);
            }
          }
        }}
        onLeave={() => leave(field.name)}
        onLeaveItem={(id, name) => leaveItem({ list: field.name, id, name })}
        onEnter={() => setQuiet((before) => new Set(before).add(field.name))}
        announce={form.attempts === 0 && !quiet.has(field.name)}
        after={after[field.name]}
      />
    );
  };
  /** The fields `shown` (a tab's, `key`): those marked `more` folded under **More Options**. */
  const draw = (shown: readonly FormField[], key = UNGROUPED) => {
    const more = shown.filter((field) => field.more === true);
    const regionId = `${moreId}-${key}-fields`;
    const summaryId = `${moreId}-${key}-summary`;
    const isOpen = opened.has(key);
    // While folded, what the folded fields hold, in a few words, so nothing set there is hidden.
    const summary = isOpen
      ? undefined
      : form.spec.moreSummary?.(form.values, key === UNGROUPED ? undefined : key);
    return (
      <div className="grid gap-3">
        {shown.filter((field) => field.more !== true).map(row)}
        {more.length === 0 ? null : (
          <>
            <div className="flex flex-wrap items-center gap-x-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-expanded={isOpen}
                aria-controls={isOpen ? regionId : undefined}
                aria-describedby={summary === undefined ? undefined : summaryId}
                onClick={() =>
                  setOpened((previous) => {
                    const next = new Set(previous);
                    if (!next.delete(key)) next.add(key);
                    return next;
                  })
                }
              >
                <ChevronRightIcon
                  aria-hidden
                  className={cn("transition-transform", isOpen && "rotate-90")}
                />
                {t("ui.form.moreOptions")}
              </Button>
              {summary === undefined ? null : (
                <span id={summaryId} className="text-xs text-muted-foreground">
                  {summary}
                </span>
              )}
            </div>
            {isOpen ? (
              <div id={regionId} className="grid gap-3">
                {more.map(row)}
              </div>
            ) : null}
          </>
        )}
      </div>
    );
  };
  const unplaced = unplacedIssues(fields, form.values, issues);
  const general =
    unplaced.length === 0 ? null : (
      <div role="alert" data-form-problems className="grid gap-0.5">
        {unplaced.map((issue) => (
          <ErrorText key={`${issue.path.join(".")} ${issue.message}`} message={issue.message} />
        ))}
      </div>
    );
  if (groups.length === 0) {
    return (
      <div ref={root} className="grid gap-3">
        {general}
        {draw(fields)}
      </div>
    );
  }
  const marker = (group: string) =>
    hasIssue(group) ? (
      <span aria-hidden className="ml-1 size-1.5 rounded-full bg-destructive" />
    ) : null;
  // Groups with headings are listed down the side, under them (LF-12): a tab list per heading.
  const headings = [...new Set(groups.flatMap((group) => group.heading ?? []))];
  if (headings.length > 0) {
    // As tall as the dialog lets it be: the nav stays put, and the section's fields scroll beside
    // it (#1409).
    return (
      <div ref={root} className="flex min-h-0 flex-1 flex-col gap-3">
        {general}
        <Tabs
          orientation="vertical"
          // A section is chosen with a click or Enter, not by focus: each heading's list has a tab to
          // focus, and the dialog's first focus would otherwise choose App's first section.
          activationMode="manual"
          value={tab}
          onValueChange={setTab}
          className="grid min-h-0 flex-1 grid-cols-[minmax(0,10rem)_minmax(0,1fr)] grid-rows-[minmax(0,1fr)] gap-4"
        >
          {/* Each scrolls on its own; the padding keeps a focus ring from being cut off. */}
          <nav
            {...(groupsLabel === undefined ? {} : { "aria-label": groupsLabel })}
            className="-m-1 flex flex-col gap-3 overflow-y-auto p-1"
          >
            {headings.map((heading, index) => (
              <div key={heading} className="flex flex-col gap-0.5">
                <p
                  id={`${navId}-${index}`}
                  className="m-0 px-2 text-xs font-semibold text-muted-foreground"
                >
                  {heading}
                </p>
                <TabsList
                  aria-labelledby={`${navId}-${index}`}
                  className="h-auto flex-col items-stretch bg-transparent p-0"
                >
                  {groups
                    .filter((group) => group.heading === heading)
                    .map((group) => (
                      <TabsTrigger
                        key={group.id}
                        value={group.id}
                        className="h-7 justify-start px-2 font-normal data-[state=active]:bg-accent data-[state=active]:text-accent-foreground"
                      >
                        {group.label}
                        {marker(group.id)}
                      </TabsTrigger>
                    ))}
                </TabsList>
              </div>
            ))}
          </nav>
          {/*
            To the dialog's edge, so its scroll bar is there. Positioned, so it holds what's
            positioned in its fields (a picture field's hidden inputs): the dialog is `fixed`, and
            would otherwise hold them and scroll itself beside it (#1437).
          */}
          <div
            data-slot="form-section"
            className="relative -my-1 -mr-4 -ml-1 min-w-0 overflow-y-auto py-1 pr-4 pl-1"
          >
            {groups.map((group) => (
              <TabsContent key={group.id} value={group.id} className="bg-transparent">
                {helpOf(group.id)}
                {draw(
                  fields.filter((field) => field.group === group.id),
                  group.id,
                )}
              </TabsContent>
            ))}
          </div>
        </Tabs>
      </div>
    );
  }
  return (
    <div ref={root} className="grid gap-3">
      {general}
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList
          {...(groupsLabel === undefined ? {} : { "aria-label": groupsLabel })}
          // Many groups wrap onto a second row in a narrow window; each row keeps the tabs' height.
          className="h-auto flex-wrap [&>*]:h-8"
        >
          {groups.map((group) => (
            <TabsTrigger key={group.id} value={group.id}>
              {group.label}
              {marker(group.id)}
            </TabsTrigger>
          ))}
        </TabsList>
        {groups.map((group) => (
          <TabsContent key={group.id} value={group.id} className="pt-3">
            {helpOf(group.id)}
            {draw(
              fields.filter((field) => field.group === group.id),
              group.id,
            )}
          </TabsContent>
        ))}
      </Tabs>
    </div>
  );
}

/**
 * Whether each kind's value is typed, key by key (UR-3, #1756): its problem waits for the focus to
 * leave it. Otherwise its change is a choice made whole (a select's option, a radio, a switch, a
 * picker), so its problem shows at once, as leaving it would. Every kind says which, so a new one
 * must choose.
 */
const TYPED: Readonly<Record<FieldKind, boolean>> = {
  text: true,
  number: true,
  time: true,
  list: true,
  // Its sides' px inputs.
  box: true,
  code: true,
  richtext: true,
  classes: true,
  // Its alt text, and its hex code.
  image: true,
  themeColor: true,
  select: false,
  toggle: false,
  slider: false,
  color: false,
  spacing: false,
  link: false,
  icon: false,
  choice: false,
  multiChoice: false,
  imageChoice: false,
  action: false,
  font: false,
  pages: false,
  block: false,
};

/** A list item's field the focus has left: the list's name, the item's id and the field's name. */
type ItemFieldLeft = { readonly list: string; readonly id: string; readonly name: string };

/** A dialog's way out: Cancel, Close or the X, each marked as one. */
const WAY_OUT = "[data-way-out]";

/**
 * Whether the focus leaving `field` (its control's box) for `next` is the person moving on in the
 * form, so its problem shows (UR-3, #1756). Not while it stays inside the field (a list's next
 * control), not for the dialog's way out (Cancel, Close, the X), which mustn't flash a problem as
 * the dialog goes, and not for another dialog over this one ("Discard your changes?"). The focus
 * going nowhere in the window (a click on the dialog's background) is moving on; the window losing
 * it (Alt+Tab, a system file dialog) isn't, as the focus comes back to the field.
 */
function leftFor(field: HTMLElement, next: EventTarget | null): boolean {
  if (!(next instanceof Element)) return field.ownerDocument.hasFocus();
  if (field.contains(next) || next.closest(WAY_OUT) !== null) return false;
  const dialog = field.closest('[role="dialog"], [role="alertdialog"]');
  return dialog === null || dialog.contains(next);
}

/**
 * `leave`, held while a pointer is pressed until the press, and the click it makes, are over (#1756).
 * A field left wrong by pressing a control below it would otherwise show its problem between the
 * press and the release, moving that control from under the pointer, so its click would be lost.
 */
function useLeaveAfterPress<A>(leave: (left: A) => void): (left: A) => void {
  const pressed = useRef(false);
  useEffect(() => {
    // The main button's press only: a right-click opens a menu, whose release may never come.
    const press = (event: PointerEvent) => {
      if (event.button === 0) pressed.current = true;
    };
    const release = () => {
      pressed.current = false;
    };
    document.addEventListener("pointerdown", press, true);
    const stop = whenPressEnds(release, { always: true });
    return () => {
      document.removeEventListener("pointerdown", press, true);
      stop();
    };
  }, []);
  return (left) => {
    if (!pressed.current) {
      leave(left);
      return;
    }
    // After the click, which the browser sends straight after the release, in the same task.
    whenPressEnds(() => setTimeout(() => leave(left), 0));
  };
}

/**
 * The ways a press ends: its release, or, where that never comes (a menu or a system popup taking
 * the pointer, the window losing the focus), its click, a context menu, a cancel or the blur.
 */
const PRESS_ENDS = ["pointerup", "pointercancel", "click", "contextmenu"] as const;

/**
 * Calls `ended` when a press ends ({@link PRESS_ENDS}): once, or `always`, each time, until the
 * returned function stops it.
 */
function whenPressEnds(ended: () => void, { always = false } = {}): () => void {
  const view = document.defaultView;
  const handle = () => {
    if (!always) stop();
    ended();
  };
  const stop = () => {
    for (const type of PRESS_ENDS) document.removeEventListener(type, handle, true);
    view?.removeEventListener("blur", handle);
  };
  for (const type of PRESS_ENDS) document.addEventListener(type, handle, true);
  view?.addEventListener("blur", handle);
  return stop;
}

/**
 * Calls `onLeave` once the focus has left `field`'s box for good ({@link leftFor}). Left for a way
 * out, it counts once the focus moves on from there inside the dialog, as Tab past Cancel to Save
 * does, and never as the dialog closes.
 */
function watchLeaving(field: HTMLElement, next: EventTarget | null, onLeave: () => void): void {
  if (leftFor(field, next)) {
    onLeave();
    return;
  }
  if (next instanceof HTMLElement && next.closest(WAY_OUT) !== null) {
    next.addEventListener("blur", (event) => watchLeaving(field, event.relatedTarget, onLeave), {
      once: true,
    });
  }
}

/**
 * One field of a form: its label, then its control (by its kind's renderer), its problem and help,
 * one under another (UR-4, #1757).
 */
function FormFieldRow({
  field,
  value,
  error,
  reserveError,
  itemErrors,
  itemOwnErrors,
  problemsRevealed,
  renderers,
  optional,
  onChange,
  onLeave,
  onLeaveItem,
  onEnter,
  announce,
  after,
}: {
  readonly field: FormField;
  readonly value: unknown;
  readonly error: string | undefined;
  readonly reserveError: boolean;
  readonly itemErrors?: FieldRendererProps["itemErrors"];
  readonly itemOwnErrors?: FieldRendererProps["itemOwnErrors"];
  readonly problemsRevealed?: number;
  readonly renderers: FieldRenderers;
  /** Whether it may be left empty, which its label says ({@link optionalOf}). */
  readonly optional: boolean;
  readonly onChange: (value: unknown) => void;
  /** The focus has left the field for another place in its form (#1756): see {@link watchLeaving}. */
  readonly onLeave: () => void;
  /** The focus has left field `name` of a list's item `id` for another place (#2617). */
  readonly onLeaveItem: (id: string, name: string) => void;
  /** The focus has come into the field while it shows a problem. */
  readonly onEnter: () => void;
  /** Whether its error is read out as it appears ({@link Field}'s `announce`). */
  readonly announce: boolean;
  /** What the form's spec draws after it (`FormSpec.after`), such as Connect beside a token. */
  readonly after: ReactNode;
}) {
  const control = (props: Omit<FieldRendererProps, "field" | "value" | "onChange" | "onCommit">) =>
    drawField(
      renderers,
      field.kind as FieldKind,
      {
        ...props,
        ...fieldOff(field.disabledReason),
        ...(itemErrors === undefined ? {} : { itemErrors }),
        ...(itemOwnErrors === undefined ? {} : { itemOwnErrors }),
        ...(problemsRevealed === undefined ? {} : { problemsRevealed }),
        field,
        value,
        onChange,
        // A form keeps its values until Save: a run of changes needs no end.
        onCommit: () => undefined,
      } as FieldRendererProps,
    );
  const wide = (node: ReactNode) => <div className={cn(WIDTH[field.width ?? "full"])}>{node}</div>;
  return (
    // The field and what's drawn after it, as one: going from a token to its Connect isn't
    // leaving it. `contents`, so it adds no box, and no gap, of its own.
    // biome-ignore lint/a11y/noStaticElementInteractions: hears the focus leaving and entering the field (#1756), and takes no input itself.
    <div
      className="contents"
      onBlur={(event) => {
        watchLeaving(event.currentTarget, event.relatedTarget, onLeave);
        // A list item's field, which its list marks, is left as a field is (#2617).
        const item =
          event.target instanceof Element
            ? event.target.closest<HTMLElement>("[data-item-field]")
            : null;
        const { listItem: id, itemField: name } = item?.dataset ?? {};
        if (item !== null && id !== undefined && name !== undefined) {
          watchLeaving(item, event.relatedTarget, () => onLeaveItem(id, name));
        }
      }}
      onFocus={error === undefined ? undefined : onEnter}
    >
      <Field
        name={field.name}
        // An on/off field's label is beside its checkbox, which draws it.
        label={field.kind === "toggle" ? undefined : field.label}
        hint={field.help}
        disabledReason={field.disabledReason}
        error={error}
        reserveError={reserveError}
        announce={announce}
        optional={optional}
      >
        {(ids, { labelId, hintId, errorId }) =>
          wide(
            control({
              id: ids.id,
              labelId,
              ...(hintId === undefined ? {} : { helpId: hintId }),
              ...(errorId === undefined ? {} : { errorId }),
            }),
          )
        }
      </Field>
      {after}
    </div>
  );
}
