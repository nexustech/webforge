import { FormDialog, type FormSaveReturn, type FormSpec } from "@webforge/editor-ui";
import { reason } from "@webforge/i18n";
import { z } from "zod";
import "./form-messages.js";

/** Props of {@link NameDialog}. */
export type NameDialogProps = {
  readonly open: boolean;
  readonly title: string;
  readonly description?: string;
  /** The field's label ("Page name"). */
  readonly label: string;
  /** The field's value each time the dialog opens. */
  readonly initialValue: string;
  /** The confirm button ("Add Page", "Rename"). */
  readonly confirm: string;
  /**
   * A line under the field, updated as the person types: the file name the page will get. None
   * while it gives `undefined`.
   */
  readonly describe?: ((value: string) => string | undefined) | undefined;
  /**
   * Lets the name be empty, and is the line under the field while it is: what an empty name does
   * (a version's Rename… puts back the name it was saved with, #1484). Without it, a name is
   * needed.
   */
  readonly empty?: string;
  /** The longest name the field takes: the model's limit for what is named. */
  readonly maxLength: number;
  /**
   * Why a name can't be used, if it can't: said under the field, with the confirm button off and
   * saying the name is taken (#1756), which is what every caller checks for.
   */
  readonly problem?: (value: string) => string | undefined;
  /**
   * A switch under the name, shown while `shown` says for the name typed: a page's _Keep the old
   * address working_ when renaming it (#862). Its value goes to `onSubmit`.
   */
  readonly option?: {
    readonly label: string;
    readonly help?: (value: string) => string;
    readonly initial: boolean;
    readonly shown: (value: string) => boolean;
  };
  /**
   * Called with the trimmed name, never an empty one unless {@link empty} allows it, and the
   * switch's value (false without one). A save that waits on main returns its promise, and why it
   * failed goes in `refused` (`useSavedByMain`, #3162).
   */
  readonly onSubmit: (value: string, option: boolean) => FormSaveReturn;
  /** Why the last name wasn't saved, beside the buttons: `FormDialog`'s. */
  readonly refused?: { readonly message: string } | undefined;
  readonly onCancel: () => void;
};

type NameValues = { readonly name: string; readonly option: boolean };

/**
 * Asks for a name: a page's when adding or renaming it, a folder's when moving a page into one, a
 * shared section's when saving one. A form (2.21): checked as the person leaves the field (#1756),
 * against a schema of the model's limit, so the editor's words say what is wrong.
 */
export function NameDialog({
  open,
  title,
  description,
  label,
  initialValue,
  confirm,
  describe,
  empty,
  maxLength,
  problem,
  option,
  onSubmit,
  refused,
  onCancel,
}: NameDialogProps) {
  const schema = z.object({
    name: z
      .string()
      .trim()
      .min(empty === undefined ? 1 : 0)
      .max(maxLength),
    option: z.boolean(),
  });
  const spec: FormSpec<NameValues, NameValues> = {
    fields: ({ name }) => {
      const typed = name.trim();
      const help = typed === "" ? empty : describe?.(typed);
      const shown = option !== undefined && typed !== "" && option.shown(typed);
      return [
        {
          kind: "text",
          name: "name",
          label,
          maxLength,
          ...(help === undefined ? {} : { help }),
        },
        ...(shown
          ? [
              {
                kind: "toggle" as const,
                name: "option",
                label: option.label,
                ...(option.help === undefined ? {} : { help: option.help(typed) }),
              },
            ]
          : []),
      ];
    },
    schema,
    // The switch counts only while it's shown.
    toModel: ({ name, option: on }) => ({
      name: name.trim(),
      option: on && option?.shown(name.trim()),
    }),
    check: ({ name }) => {
      const typed = name.trim();
      const issue = typed === "" ? undefined : problem?.(typed);
      return issue === undefined ? [] : [{ path: ["name"], message: issue }];
    },
    // Save off, saying why, while there's no name or it's taken (#1756). Too long is said by the
    // form, from the schema's limit (#2231).
    holdSave: ({ name }, problems) => {
      if (problems.length === 0) return false;
      return name.trim() === "" ? reason("form.held.noName") : reason("form.held.nameTaken");
    },
  };
  return (
    <FormDialog
      open={open}
      title={title}
      {...(description === undefined ? {} : { description })}
      confirm={confirm}
      spec={spec}
      initial={{ name: initialValue, option: option?.initial ?? false }}
      onSave={(values) => onSubmit(values.name, values.option)}
      refused={refused}
      onCancel={onCancel}
    />
  );
}
