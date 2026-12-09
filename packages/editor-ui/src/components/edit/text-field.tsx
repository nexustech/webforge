import { t } from "@webforge/i18n";
import { describedBy } from "../ui/field-control.js";
import { Input } from "../ui/input.js";
import { Textarea } from "../ui/textarea.js";
import type { FieldRendererProps } from "./field-spec.js";
import { PasswordInput } from "./password-input.js";
import { useDraft } from "./use-draft.js";

/** The share of a counted field's limit from which its count shows. */
const COUNT_FROM = 0.8;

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
    // text area shows one, so nothing names a count that isn't there.
    const countId = `${id}-count`;
    const max = field.counted === true && field.multiline === true ? field.maxLength : undefined;
    const count =
      max !== undefined && stored.length >= max * COUNT_FROM ? (
        <p id={countId} className="m-0 text-2xs text-muted-foreground">
          {t("form.count", { count: stored.length, max })}
        </p>
      ) : null;
    const shared = {
      id,
      value: stored,
      placeholder: field.placeholder,
      maxLength: field.maxLength,
      disabled,
      "aria-invalid": errorId !== undefined,
      "aria-describedby": describedBy(count === null ? undefined : countId, errorId, helpId),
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
        <Textarea {...shared} onChange={(event) => onChange(event.target.value)} />
        {count}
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
