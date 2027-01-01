import { Button, PasswordInput, RoomFor, useUnsavedChanges } from "@webforge/editor-ui";
import { reason, t } from "@webforge/i18n";
import { useId, useState } from "react";
import {
  type AssistantApi,
  type AssistantStatus,
  type KeyFor,
  serverHost,
} from "../../shared/ipc/assistant.js";
import { callMain } from "../call-main.js";
import { useOpeningState } from "../shell/command-dialog.js";
import { useRunning } from "../use-running.js";
import { errorMessage } from "./error-actions.js";
import { SignInOutcome } from "./SignInOutcome.js";
import type { SignInStatus } from "./sign-in-words.js";

/** Props of {@link KeyForm}. */
export type KeyFormProps = {
  /** The opening of Assistant settings it's in, `null` while that's closed. */
  readonly opened: object | null;
  /** The field's name: which key it takes. */
  readonly label: string;
  readonly api: Pick<AssistantApi, "setKey">;
  /** Where the key goes, as the form was drawn: main refuses it once that has changed (#3135). */
  readonly provider: KeyProvider;
  /**
   * A key is on its way to main. Gives back what to call if main refuses it, as another provider is
   * chosen now (#3135): its caller says so, as this form goes once the window hears of the change.
   */
  readonly onKeyAsked: () => () => void;
};

/** A provider whose key the person can paste. */
type KeyProvider = Extract<AssistantStatus["provider"], { kind: "openrouter" | "server" }>;

/** What a key's check says when `provider` didn't answer: a server is named (#2652, #3135). */
function offlineWords(provider: KeyProvider): string {
  if (provider.kind === "openrouter") return t("assistant.signIn.offline");
  if (provider.onLocalNetwork) return errorMessage("offline", provider);
  return t("assistant.provider.saveKey.offline", { host: serverHost(provider.baseUrl) });
}

/**
 * A key the person pastes for the provider requests go to (AIA-1): OpenRouter's, instead of signing
 * in, or another server's. Main keeps it in the system's keychain; the field holds it only until
 * then, so a key that couldn't be saved needn't be found again (#3085), and it's never logged. A
 * caller that can change where requests go gives it a React `key` for each place, so a key pasted
 * for one is never saved for another.
 */
export function KeyForm({ opened, label, api, provider, onKeyAsked }: KeyFormProps) {
  const id = useId();
  const [key, setKey] = useState("");
  const [saving, whileSaving] = useRunning();
  // How the last save came out, in this opening of the settings only (#2528).
  const [said, setSaid] = useOpeningState<SignInStatus | undefined>(opened);
  // The key on its way to main, which closing the settings doesn't stop.
  const [onItsWay, setOnItsWay] = useState("");
  // A key pasted and not saved yet: Assistant settings asks before losing it (#1439).
  useUnsavedChanges(key !== "" && key !== onItsWay);
  const save = async () => {
    const sent = key;
    const keyFor: KeyFor =
      provider.kind === "server"
        ? { kind: provider.kind, baseUrl: provider.baseUrl }
        : { kind: provider.kind };
    setSaid(undefined);
    const providerChanged = onKeyAsked();
    setOnItsWay(sent);
    // said: assistant.provider.saveKey.failed
    const result = await callMain(() => api.setKey(sent, keyFor), { context: "assistant.key" });
    const status = result?.status ?? "failed";
    setOnItsWay("");
    // Only the key that was saved: one pasted meanwhile stays.
    if (status === "signed-in") setKey((now) => (now === sent ? "" : now));
    if (status === "provider-changed") providerChanged();
    else setSaid(status);
  };
  return (
    <>
      <form
        className="flex items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (key !== "") whileSaving(save);
        }}
      >
        <div className="flex flex-1 flex-col gap-1 text-xs">
          {/* Its label beside it, not around it: the show button isn't part of its name. */}
          <label htmlFor={`${id}-key`}>{label}</label>
          {/* Shown on request, as every secret field is (#1735), and hidden again as it's sent. */}
          <PasswordInput
            id={`${id}-key`}
            what="key"
            value={key}
            sending={saving}
            onChange={(event) => setKey(event.currentTarget.value)}
          />
        </div>
        <Button
          size="sm"
          type="submit"
          unavailable={
            (saving && reason("assistant.provider.saveKey.saving.reason")) ||
            (key === "" && reason("assistant.provider.saveKey.empty"))
          }
        >
          {/* As wide as the longer label, whichever it shows, so the field keeps its width. */}
          <RoomFor
            room={saving ? t("assistant.provider.saveKey") : t("assistant.provider.saveKey.saving")}
            className="text-center"
          >
            {saving ? t("assistant.provider.saveKey.saving") : t("assistant.provider.saveKey")}
          </RoomFor>
        </Button>
      </form>
      <SignInOutcome
        said={said}
        words={{ failed: t("assistant.provider.saveKey.failed"), offline: offlineWords(provider) }}
      />
    </>
  );
}
