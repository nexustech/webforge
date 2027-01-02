import {
  type FieldRenderers,
  FieldRenderersProvider,
  FormDialog,
  type FormSpec,
} from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { useState } from "react";
import { z } from "zod";
import { type CodePlace, codeAt, writeCode } from "../editor/editing/code-edit.js";
import type { EditorSession } from "../editor/editor-session.js";
import type { DialogRequest } from "../shell/dialog-request.js";

/** The code open in the larger editor (#1223): where it is, what it's called, and its text then. */
export type LargerCode = {
  readonly place: CodePlace;
  /** "Custom Code: HTML". */
  readonly title: string;
  readonly label: string;
  readonly code: string;
};

/** What opens the larger editor on `place`; nothing once its element has gone. */
export function openLargerCode(
  request: DialogRequest<LargerCode>,
  session: EditorSession,
  place: CodePlace,
  names: { readonly item: string; readonly field: string },
): void {
  const code = codeAt(session, place);
  if (code === undefined) return;
  request.open({ place, title: t("codeEditor.larger.title", names), label: names.field, code });
}

type Values = { readonly code: string };

const schema = z.strictObject({ code: z.string() });

const specOf = (label: string): FormSpec<Values, Values> => ({
  fields: [{ kind: "code", name: "code", label, language: "html", large: true, optional: false }],
  schema,
  toModel: (values) => values,
});

/**
 * *Open in a Larger Editor…* (#1223): an element's code in a dialog, saved as one undo step. If the
 * element has gone by then, the dialog stays open and says so, so the code can be copied.
 */
export function largerCodeDialog({
  request,
  session,
  renderers,
  flush,
}: {
  readonly request: DialogRequest<LargerCode>;
  readonly session: EditorSession;
  readonly renderers: FieldRenderers;
  /** Ends a canvas text session before the code is saved. */
  readonly flush: () => void;
}) {
  return function LargerCodeDialog() {
    const open = request.useOpen();
    // What it last had, kept while the dialog closes.
    const [shown, setShown] = useState(open?.value);
    const [refused, setRefused] = useState<{ readonly message: string }>();
    if (open !== null && open.value !== shown) {
      setShown(open.value);
      setRefused(undefined);
    }
    if (shown === undefined) return null;
    return (
      <FieldRenderersProvider renderers={renderers}>
        <FormDialog
          open={open !== null}
          size="lg"
          title={shown.title}
          description={t("codeEditor.larger.description")}
          confirm={t("codeEditor.larger.save")}
          spec={specOf(shown.label)}
          initial={{ code: shown.code }}
          refused={refused}
          onSave={({ code }) => {
            flush();
            if (writeCode(session, shown.place, code)) request.close();
            else setRefused({ message: t("codeEditor.larger.gone") });
          }}
          onCancel={request.close}
        />
      </FieldRenderersProvider>
    );
  };
}
