import { formatNumber, plural, t } from "@webforge/i18n";
import { cn } from "../../lib/cn.js";
import { describedBy } from "../ui/field-control.js";
import { Input } from "../ui/input.js";
import { Textarea } from "../ui/textarea.js";
import type { FieldRendererProps } from "./field-spec.js";
import { PasswordInput } from "./password-input.js";
import { useDraft } from "./use-draft.js";

/** The percents of a counted field's limit it's announced at, highest first (UI rules §8.5). */
const COUNT_STEPS = [95, 80] as const;
/** The share of its limit from which its count shows: its lowest step. */
const COUNT_FROM = Math.min(...COUNT_STEPS) / 100;

/**
 * How near its limit a counted field's text is: what its status region announces, once each time
 * the text crosses into a new step, never on each key (UI rules §8.5, a screen reader hears what a
 * sighted person sees happen).
 */
function countAnnouncement(length: number, max: number): string {
  // The limit as the count under the field writes it: "2,000".
  const limit = formatNumber(max);
  if (length > max) return t("form.countOver", { max: limit });
  const step = COUNT_STEPS.find((percent) => length * 100 >= max * percent);
  return step === undefined ? "" : t("form.countUsed", { percent: step, max: limit });
}

/**
 * A one-line text field. Every keystroke is a change; leaving the field ends the run.
 *
 * A field with `validate` (an anchor ID, CSS classes) changes nothing while the user types: they
 * may pass through invalid text on the way to valid text. Leaving the field or pressing Enter
 * reports the text if it is valid, else shows why not and keeps it; Esc goes back to the value.
 */
export function TextField({
  id,
  helpId,
  errorId,
  disabled = false,
  field,
  value,
  onChange,
  onCommit,
}: FieldRendererProps<"text">) {
  const stored = typeof value === "string" ? value : "";
  const draft = useDraft(stored);
  const { validate } = field;
  if (validate === undefined) {
    // How much of its limit a counted field uses, once its text nears it (AS-1, 5.54). Only a
    // text area shows one, so nothing names a count that isn't there. It has no hard cap, so a
    // long paste is kept whole: the count goes past the limit, and Save says it's too long (UI
    // rules §9.1, what they entered stays when there's a problem).
    const countId = `${id}-count`;
    const max = field.counted === true && field.multiline === true ? field.maxLength : undefined;
    const counting = max !== undefined && stored.length >= max * COUNT_FROM;
    const count =
      max === undefined ? null : !counting ? (
        // Its line is kept, empty, so the count's showing moves nothing below it (#2773).
        <p aria-hidden="true" data-slot="count-room" className="m-0 text-2xs">
          &nbsp;
        </p>
      ) : (
        // Over the limit in the error's colour, as the words and the status region say it too.
        <p
          id={countId}
          className={cn(
            "m-0 text-2xs",
            stored.length > max ? "text-destructive-text" : "text-muted-foreground",
          )}
        >
          {plural("form.count", max, { length: formatNumber(stored.length) })}
        </p>
      );
    // There before the count shows, so what it later says is read out.
    const status =
      max === undefined ? null : (
        <p role="status" className="sr-only">
          {countAnnouncement(stored.length, max)}
        </p>
      );
    const shared = {
      id,
      value: stored,
      placeholder: field.placeholder,
      maxLength: max === undefined ? field.maxLength : undefined,
      disabled,
      "aria-invalid": errorId !== undefined,
      "aria-describedby": describedBy(counting ? countId : undefined, errorId, helpId),
      onBlur: onCommit,
    };
    if (field.multiline !== true && field.inputType === "password") {
      // A password, a token or a key: shown on request (#1735).
      return (
        <PasswordInput
          {...shared}
          what={field.secret ?? "password"}
          onChange={(event) => onChange(event.target.value)}
        />
      );
    }
    return field.multiline === true ? (
      <>
        {/* A counted text is a long one: twice as tall, to say so. */}
        <Textarea
          {...shared}
          className={max === undefined ? undefined : "h-32"}
          onChange={(event) => onChange(event.target.value)}
        />
        {count}
        {status}
      </>
    ) : (
      <Input
        {...shared}
        type={field.inputType ?? "text"}
        onChange={(event) => onChange(event.target.value)}
      />
    );
  }
  const commit = () => {
    if (!draft.typed) {
      return;
    }
    if (draft.text === stored) {
      // Typed back to what it was: nothing to check or change.
      draft.drop();
      onCommit();
      return;
    }
    const problem = validate(draft.text);
    if (problem !== undefined) {
      draft.refuse(problem);
      return;
    }
    draft.drop();
    onChange(draft.text);
    onCommit();
  };
  // Its own check's message, before the one the panel shows (`errorId`).
  const checkId = `${id}-check`;
  const Control = field.inputType === "password" ? PasswordInput : Input;
  return (
    <>
      <Control
        id={id}
        {...(field.inputType === "password"
          ? { what: field.secret ?? "password" }
          : { type: field.inputType ?? "text" })}
        value={draft.text}
        placeholder={field.placeholder}
        maxLength={field.maxLength}
        spellCheck={false}
        disabled={disabled}
        aria-invalid={draft.problem !== null || errorId !== undefined}
        aria-describedby={describedBy(
          draft.problem === null ? undefined : checkId,
          errorId,
          helpId,
        )}
        onChange={(event) => draft.type(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            commit();
          } else if (event.key === "Escape" && draft.typed) {
            draft.drop();
          }
        }}
      />
      {draft.problem === null ? null : (
        <p id={checkId} className="text-2xs text-destructive-text">
          {draft.problem}
        </p>
      )}
    </>
  );
}
