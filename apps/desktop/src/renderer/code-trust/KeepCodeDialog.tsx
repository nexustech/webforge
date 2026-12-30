import { ConfirmDialog } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { useState } from "react";
import { useStore } from "zustand";
import type { StoreApi } from "zustand/vanilla";
import type { ComponentQuestion } from "../editor/code-trust.js";

/**
 * *Keep the Code…* for one of the site's own components that came with the site (C7, #2165): what
 * keeping it means, in the words adding one from a file has, and that the page then shows it.
 */
export function KeepCodeDialog({
  state,
}: {
  readonly state: StoreApi<{ readonly question: ComponentQuestion }>;
}) {
  const question = useStore(state, (current) => current.question);
  // Its words stay as it fades out.
  const [name, setName] = useState("");
  if (question !== null && question.name !== name) setName(question.name);
  return (
    <ConfirmDialog
      open={question !== null}
      title={t("componentImport.keep.title", { name })}
      description={
        <>
          <p>{t("componentImport.trust")}</p>
          <p>{t("componentImport.keep.after")}</p>
        </>
      }
      confirm={t("componentImport.keep.confirm")}
      cancel={t("componentImport.keep.cancel")}
      onConfirm={() => question?.answer(true)}
      onCancel={() => question?.answer(false)}
    />
  );
}
