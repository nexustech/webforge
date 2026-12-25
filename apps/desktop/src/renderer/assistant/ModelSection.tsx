import {
  Button,
  Check,
  ConfirmDialog,
  ErrorText,
  Loading,
  PasswordInput,
  Select,
  useUnsavedChanges,
} from "@webforge/editor-ui";
import { formatFacts, reason, t } from "@webforge/i18n";
import { useEffect, useId, useRef, useState } from "react";
import type { AssistantApi, AssistantModel, AssistantStatus } from "../../shared/ipc/assistant.js";
import { useLoaded } from "../editor/use-loaded.js";
import { focusIfFallen } from "../focus-fallen.js";
import { reportFailure } from "../log.js";
import { AssistantError } from "./AssistantError.js";
import { ErrorActions } from "./ErrorActions.js";
import { errorActions } from "./error-actions.js";
import { money } from "./money.js";
import { type SignInStatus, signInKey } from "./sign-in-words.js";
import { useStatusCall } from "./use-status-call.js";

/** Props of {@link ModelSection}. */
export type ModelSectionProps = {
  /** The opening of Assistant settings it's in, `null` while that's closed. */
  readonly opened: object | null;
  readonly status: AssistantStatus;
  readonly api: Pick<AssistantApi, "models" | "update" | "setKey">;
  readonly onStatus: (status: AssistantStatus) => void;
};

/** A model as the list names it: its name and maker, its rough cost a reply, and *tested*. */
function labelOf(model: AssistantModel): string {
  const parts = [model.maker === null ? model.name : `${model.name}, ${model.maker}`];
  if (model.perReplyUsd !== null) {
    parts.push(t("assistant.model.perReply", { cost: money(model.perReplyUsd) }));
  }
  if (model.tested) parts.push(t("assistant.model.tested"));
  return formatFacts(parts);
}

/**
 * Which model answers (AIA-8, ADR 0026 §2), in the assistant's settings: the provider's models, the
 * ones Webforge has tested marked, each with its rough cost a reply; one over the price threshold
 * asks once before it's chosen. *Advanced* allows models that may keep requests, after a warning
 * (AIA-7), and takes an OpenRouter key pasted instead of signing in (AIA-1).
 */
export function ModelSection({ opened, status, api, onStatus }: ModelSectionProps) {
  const id = useId();
  const [pricey, setPricey] = useState<AssistantModel | undefined>(undefined);
  const [warning, setWarning] = useState(false);
  const [key, setKey] = useState("");
  const [said, setSaid] = useState<SignInStatus | undefined>(undefined);
  // A key pasted and not used yet: Assistant settings asks before losing it (#1439).
  useUnsavedChanges(key !== "");
  const ready = status.provider.kind !== "openrouter" || status.provider.signedIn;
  // The whole provider: its kind, address, sign-in and whether it has a key.
  const provider = JSON.stringify(status.provider);
  const allowing = status.allowRetainingModels;
  // Each Try Again under the list's error (#2666): a new key, so the list is read again.
  const [tries, setTries] = useState(0);
  // The list again whenever the provider, the sign-in, the key or what it may offer changes, never
  // the old provider's list in the meantime: main takes any id, so picking from it would save a
  // model the new provider doesn't have.
  const listed = useLoaded(
    ready ? [api, provider, allowing, tries] : undefined,
    () => api.models(),
    { context: "assistant.models" },
  );
  // The provider's models, what went wrong, or nothing yet.
  const models =
    listed.status === "loading"
      ? undefined
      : listed.status === "failed"
        ? "failed"
        : listed.value.status === "ok"
          ? listed.value.models
          : listed.value.status;
  // Try Again goes as the list loads, and the dialog keeps the focus meanwhile; once the list or
  // the error is back, the focus moves to its first control, the model list or Try Again, unless
  // the person has gone on to another while a slow server answered. `refocus` is the try whose
  // answer moves it: the effect of the answer before it can still be waiting when Try Again is
  // pressed, and mustn't take the focus move meant for the next one (#2716). The new try never
  // matches an old answer: `useLoaded` gives loading in the same render as the new `tries`.
  const list = useRef<HTMLDivElement>(null);
  const refocus = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (models === undefined || refocus.current !== tries) return;
    refocus.current = undefined;
    focusIfFallen(list.current, "select, button");
  }, [models, tries]);
  // Each control says beside itself when main couldn't make its change (#2754). The model's is
  // about one of this provider's: with another's list, it goes.
  const call = { opened, onStatus, context: "assistant.model" };
  const choosing = useStatusCall({ ...call, about: status.provider });
  const reviewing = useStatusCall(call);
  const retaining = useStatusCall(call);
  const use = ({ id: modelId }: AssistantModel) => void choosing.ask(() => api.update({ modelId }));
  const allowRetaining = (allowRetainingModels: boolean) =>
    void retaining.ask(() => api.update({ allowRetainingModels }));
  const choose = (picked: AssistantModel) => {
    if (picked.pricey) setPricey(picked);
    else use(picked);
  };
  return (
    <section aria-labelledby={`${id}-title`} className="flex flex-col gap-2">
      <h3 id={`${id}-title`} className="m-0 text-sm font-semibold">
        {t("assistant.model.title")}
      </h3>
      <div ref={list} className="contents">
        {!ready ? (
          <p className="m-0 text-xs text-muted-foreground">{t("assistant.model.signInFirst")}</p>
        ) : models === undefined ? (
          <Loading className="items-start text-xs">{t("assistant.loading")}</Loading>
        ) : typeof models === "string" ? (
          <div className="flex flex-col gap-1">
            <AssistantError code={models} provider={status.provider} />
            {/* The panel's own actions for the code: here, only Try Again has a handler (#2666). */}
            <ErrorActions
              actions={errorActions(models, status.provider)}
              onRetry={() => {
                refocus.current = tries + 1;
                setTries(tries + 1);
              }}
            />
          </div>
        ) : (
          <label className="flex flex-col gap-1 text-xs">
            {t("assistant.model.field")}
            <Select
              options={[
                ...(status.model === null ? [{ value: "", label: t("assistant.model.none") }] : []),
                // The model that answers, even when the list no longer offers it (a model that may
                // keep requests, no longer allowed; one the server stopped offering), so the list
                // doesn't show another as chosen.
                ...(status.model !== null && !models.some((model) => model.id === status.model?.id)
                  ? [{ value: status.model.id, label: labelOf(status.model) }]
                  : []),
                ...models.map((model) => ({ value: model.id, label: labelOf(model) })),
              ]}
              value={status.model?.id ?? ""}
              onChange={(event) => {
                const picked = models.find((each) => each.id === event.currentTarget.value);
                if (picked !== undefined) choose(picked);
              }}
            />
          </label>
        )}
      </div>
      {choosing.failed ? <ErrorText role="alert" message={t("assistant.model.failed")} /> : null}
      <details className="text-xs">
        <summary className="cursor-pointer">{t("assistant.model.advanced")}</summary>
        <div className="mt-2 flex flex-col gap-2">
          {/* AIA-5's Review before applying (6.9e): a reply's changes wait for Apply Changes. */}
          <Check
            label={t("assistant.model.reviewBeforeApplying")}
            hint={t("assistant.model.reviewBeforeApplyingHint")}
            checked={status.reviewBeforeApplying}
            onChange={(checked) =>
              void reviewing.ask(() => api.update({ reviewBeforeApplying: checked }))
            }
          />
          {reviewing.failed ? (
            <ErrorText role="alert" message={t("assistant.model.settingFailed")} />
          ) : null}
          <Check
            label={t("assistant.model.allowRetaining")}
            hint={t("assistant.model.allowRetainingHint")}
            checked={status.allowRetainingModels}
            onChange={(checked) => {
              if (checked) setWarning(true);
              else allowRetaining(false);
            }}
          />
          {retaining.failed ? (
            <ErrorText role="alert" message={t("assistant.model.settingFailed")} />
          ) : null}
          {status.provider.kind === "openrouter" ? (
            <form
              className="flex items-end gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                if (key === "") return;
                setSaid(undefined);
                void api
                  .setKey(key)
                  .catch((error: unknown) => {
                    reportFailure("assistant.key", error);
                    return { status: "failed" as const };
                  })
                  .then((result) => setSaid(result.status));
                setKey("");
              }}
            >
              <div className="flex flex-1 flex-col gap-1">
                {/* Its label beside it, not around it: the show button isn't part of its name. */}
                <label htmlFor={`${id}-key`}>{t("assistant.model.openRouterKey")}</label>
                {/* Shown on request, as every secret field is (#1735). */}
                <PasswordInput
                  id={`${id}-key`}
                  what="key"
                  value={key}
                  onChange={(event) => setKey(event.currentTarget.value)}
                />
              </div>
              <Button
                size="sm"
                type="submit"
                unavailable={key === "" && reason("assistant.provider.saveKey.empty")}
              >
                {t("assistant.provider.saveKey")}
              </Button>
            </form>
          ) : null}
          {said === undefined ? null : (
            <p role="status" className="m-0">
              {t(signInKey(said))}
            </p>
          )}
        </div>
      </details>
      <ConfirmDialog
        open={pricey !== undefined}
        title={t("assistant.model.priceyTitle")}
        description={t("assistant.model.priceyBody", {
          model: pricey?.name ?? "",
          cost: money(pricey?.perReplyUsd ?? 0),
        })}
        confirm={t("assistant.model.usePricey")}
        cancel={t("assistant.model.cancel")}
        onConfirm={() => {
          if (pricey !== undefined) use(pricey);
          setPricey(undefined);
        }}
        onCancel={() => setPricey(undefined)}
      />
      <ConfirmDialog
        open={warning}
        title={t("assistant.model.retainingTitle")}
        description={t("assistant.model.retainingBody")}
        confirm={t("assistant.model.allowRetainingConfirm")}
        cancel={t("assistant.model.cancel")}
        onConfirm={() => {
          allowRetaining(true);
          setWarning(false);
        }}
        onCancel={() => setWarning(false)}
      />
    </section>
  );
}
