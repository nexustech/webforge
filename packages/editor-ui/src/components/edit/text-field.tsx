import { cn } from "../../lib/cn.js";
import { describedBy, fieldControlClass } from "./field-control.js";
import type { FieldRendererProps } from "./field-spec.js";
import { PasswordInput } from "./password-input.js";
import { useDraft } from "./use-draft.js";

export { describedBy, fieldControlClass };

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
    const shared = {
      id,
      value: stored,
      placeholder: field.placeholder,
      maxLength: field.maxLength,
      disabled,
      "aria-invalid": errorId !== undefined,
      "aria-describedby": describedBy(errorId, helpId),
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
      <textarea
        {...shared}
        className={cn(fieldControlClass, "h-16 resize-none py-1")}
        onChange={(event) => onChange(event.target.value)}
      />
    ) : (
      <input
        {...shared}
        type={field.inputType ?? "text"}
        className={fieldControlClass}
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
  const Input = field.inputType === "password" ? PasswordInput : "input";
  return (
    <>
      <Input
        id={id}
        {...(field.inputType === "password"
          ? { what: field.secret ?? "password" }
          : { type: field.inputType ?? "text", className: fieldControlClass })}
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
