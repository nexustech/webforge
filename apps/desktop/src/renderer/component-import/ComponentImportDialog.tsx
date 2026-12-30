import {
  Button,
  CopyButton,
  Dialog,
  DialogCancel,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Loading,
} from "@webforge/editor-ui";
import { formatList, plural, reason, t } from "@webforge/i18n";
import type { ComponentId, ComponentProblem } from "@webforge/model";
import { problemWords } from "@webforge/site-components/catalogue-data";
import { TriangleAlertIcon } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { useStore } from "zustand";
import type { CodeTrust } from "../editor/code-trust.js";
import { HelpButton } from "../help/index.js";
import { useLastShown } from "../shell/last-shown.js";
import type { ComponentImport, ImportState } from "./component-import.js";

/** Props of {@link ComponentImportDialog}. */
export type ComponentImportDialogProps = {
  readonly controller: ComponentImport;
  /** The site's own components whose code isn't trusted on this computer. */
  readonly untrustedComponents: CodeTrust["untrustedComponents"];
  /** Asks whether to keep the code of one that's in the site already. */
  readonly keepCode: (id: ComponentId) => void;
  /** Puts `text` on the clipboard; rejects when it can't. */
  readonly copyText: (text: string) => Promise<unknown>;
  /** Says the list couldn't be copied. */
  readonly copyFailed: () => void;
};

/** A problem as text: its line, what's wrong, and what the code's own error said, marked as that. */
function problemText(problem: ComponentProblem): string {
  const { line, details } = problem;
  const words = problemWords(problem);
  return [
    line === undefined ? words : t("componentImport.atLine", { line, problem: words }),
    ...(details === undefined ? [] : [t("componentImport.details", { details })]),
  ].join("\n");
}

function Problem({ problem }: { readonly problem: ComponentProblem }) {
  const { line, details } = problem;
  return (
    <li className="[overflow-wrap:anywhere] select-text">
      {line === undefined ? null : (
        <span className="block text-xs text-muted-foreground">
          {t("componentImport.line", { line })}
        </span>
      )}
      {problemWords(problem)}
      {details === undefined ? null : (
        <span className="block text-xs text-muted-foreground">
          {t("componentImport.details", { details })}
        </span>
      )}
    </li>
  );
}

/** What a check found, in a list that scrolls by itself, so what's round it stays in view. */
function Problems({
  problems,
  label,
}: {
  readonly problems: readonly ComponentProblem[];
  /** The id of the words that name the list. */
  readonly label: string;
}) {
  return (
    <section
      aria-labelledby={label}
      // It takes the focus, so the keyboard can scroll it (axe).
      // biome-ignore lint/a11y/noNoninteractiveTabindex: a region that scrolls
      tabIndex={0}
      className="min-h-16 shrink overflow-y-auto rounded-md border border-border bg-panel p-2 outline-none focus-visible:focus-ring"
    >
      <ul className="m-0 list-none space-y-2 p-0 text-sm">
        {problems.map((problem) => (
          <Problem key={problemText(problem)} problem={problem} />
        ))}
      </ul>
    </section>
  );
}

/** The most field names the dialog says: the rest are counted. */
const NAMES_MAX = 5;

/** `names` as a list a person reads, each in quotes. */
const namesOf = (names: readonly string[]) =>
  formatList(
    names.slice(0, NAMES_MAX).map((name) => t("history.namedItem", { name })),
    { more: Math.max(0, names.length - NAMES_MAX) },
  );

/** What went wrong, read out as it comes. */
function Failure({ children }: { readonly children: ReactNode }) {
  return (
    <p role="alert" className="m-0 text-sm [overflow-wrap:anywhere]">
      {children}
    </p>
  );
}

/** What the dialog says at each step, between its title and its buttons. */
function Body({ state, untrusted }: { readonly state: ImportState; readonly untrusted: boolean }) {
  const label = useId();
  switch (state.step) {
    case "closed":
      return null;
    case "checking":
      return (
        // Its height is there before its words, which only a check that takes a while shows.
        <div className="flex min-h-16 items-center justify-center">
          <Loading className="[overflow-wrap:anywhere]">
            {t("componentImport.checking", { file: state.file })}
          </Loading>
        </div>
      );
    case "notPicked":
      return <Failure>{t("componentImport.failed.pick")}</Failure>;
    case "unchecked":
      return <Failure>{t("componentImport.failed")}</Failure>;
    case "unread":
      return <Failure>{t(`componentImport.file.${state.reason}`, { file: state.file })}</Failure>;
    case "severalNamed":
      return (
        <Failure>{t(`componentImport.severalNamed.${state.place}`, { name: state.name })}</Failure>
      );
    case "already":
      return (
        <Failure>
          {t(untrusted ? "componentImport.alreadyUntrusted" : "componentImport.already", {
            name: state.name,
          })}
        </Failure>
      );
    case "refused":
      return (
        <>
          <Failure>{t("componentImport.refused")}</Failure>
          <h3 id={label} className="m-0 text-sm font-medium">
            {t("componentImport.problems")}
          </h3>
          <Problems problems={state.problems} label={label} />
        </>
      );
    case "passed": {
      const { draft, name, warnings, replaces, busy, failed } = state;
      const kind = replaces === undefined ? "add" : "replace";
      // A form is in view whatever else there is: the rest scroll under it.
      const forms = warnings.filter(({ code }) => code === "form");
      const others = warnings.filter(({ code }) => code !== "form");
      return (
        <>
          <p role="status" className="m-0 text-sm [overflow-wrap:anywhere]">
            {replaces === undefined
              ? t(`componentImport.passed.${draft.descriptor.place}`, { name })
              : replaces.pages === 0
                ? t("componentImport.replaces.unused", { name: replaces.name })
                : plural("componentImport.replaces", replaces.pages, { name: replaces.name })}
          </p>
          {replaces === undefined || replaces.losing.length === 0 ? null : (
            <p className="m-0 text-sm [overflow-wrap:anywhere]">
              {t("componentImport.replaces.losing", { fields: namesOf(replaces.losing) })}
            </p>
          )}
          {warnings.length === 0 ? null : (
            <>
              <div className="flex gap-2 text-sm">
                <TriangleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
                <div className="min-w-0">
                  <h3 id={label} className="m-0 text-sm font-medium">
                    {t(`componentImport.warnings.${kind}`)}
                  </h3>
                  <p className="m-0 text-muted-foreground">
                    {t(`componentImport.warningsBody.${kind}`)}
                  </p>
                  {forms.length === 0 ? null : (
                    <ul className="m-0 mt-2 list-none space-y-2 p-0">
                      {forms.map((problem) => (
                        <Problem key={problemText(problem)} problem={problem} />
                      ))}
                    </ul>
                  )}
                </div>
              </div>
              {others.length === 0 ? null : <Problems problems={others} label={label} />}
            </>
          )}
          <p className="m-0 text-sm">{t("componentImport.trust")}</p>
          <Loading busy={busy} className="[overflow-wrap:anywhere]">
            {t(`componentImport.adding.${kind}`, { name })}
          </Loading>
          {failed === undefined ? null : (
            <Failure>
              {t(
                failed === "trust"
                  ? `componentImport.trustFailed.${kind}`
                  : `componentImport.failed.${kind}`,
              )}
            </Failure>
          )}
        </>
      );
    }
  }
}

/**
 * *Add from a File…* (C7, #2165): the check of the file the person picked, what it found, and what
 * keeping its code means, or which one it replaces and what goes with that. Closing it any way
 * leaves the site as it was, and trusts nothing unless its code was being kept just then.
 */
export function ComponentImportDialog({
  controller,
  untrustedComponents,
  keepCode,
  copyText,
  copyFailed,
}: ComponentImportDialogProps) {
  const now = useStore(controller.state);
  const state = useLastShown(now.step === "closed" ? null : now) ?? now;
  const [copied, setCopied] = useState<readonly ComponentProblem[]>();
  const notKept = useStore(untrustedComponents);
  const untrusted = state.step === "already" && notKept.has(state.id);
  const problems =
    state.step === "refused" ? state.problems : state.step === "passed" ? state.warnings : [];
  const busy = state.step === "passed" && state.busy;

  const copy = () => {
    void copyText(problems.map(problemText).join("\n\n")).then(
      () => setCopied(problems),
      copyFailed,
    );
  };
  const primary = (() => {
    switch (state.step) {
      case "closed":
      case "checking":
        return null;
      case "passed": {
        const isNew = state.replaces === undefined;
        return (
          <Button
            type="button"
            unavailable={
              busy &&
              reason(
                isNew
                  ? "componentImport.adding.add.reason"
                  : "componentImport.adding.replace.reason",
              )
            }
            onClick={() => void controller.keepAndAdd()}
          >
            {t(isNew ? "componentImport.keepAndAdd" : "componentImport.keepAndReplace")}
          </Button>
        );
      }
      case "unchecked":
        return (
          <Button type="button" onClick={() => void controller.checkAgain()}>
            {t("componentImport.tryAgain")}
          </Button>
        );
      case "already":
        if (untrusted) {
          return (
            <Button
              type="button"
              onClick={() => {
                controller.close();
                keepCode(state.id);
              }}
            >
              {t("componentImport.keep.command")}
            </Button>
          );
        }
        break;
      default:
    }
    return (
      <Button type="button" onClick={() => void controller.pick()}>
        {t("componentImport.chooseAnother")}
      </Button>
    );
  })();

  return (
    <Dialog
      open={now.step !== "closed"}
      onOpenChange={(open) => {
        if (!open) controller.close();
      }}
    >
      <DialogContent
        aria-describedby={undefined}
        aria-busy={busy || state.step === "checking"}
        className="flex flex-col sm:max-w-lg"
      >
        <DialogHeader>
          <DialogTitle>{t("componentImport.title")}</DialogTitle>
        </DialogHeader>
        <Body state={state} untrusted={untrusted} />
        <DialogFooter className="shrink-0">
          {problems.length === 0 ? null : (
            <CopyButton
              type="button"
              variant="outline"
              copied={copied === problems}
              label={t("componentImport.copyList")}
              copiedLabel={t("componentImport.copied")}
              onClick={copy}
            />
          )}
          <DialogCancel onClick={() => controller.close()} />
          {primary}
        </DialogFooter>
        {/* Last, so the dialog's own first control takes the focus as it opens. */}
        <HelpButton topic="addFromFile" className="absolute top-2.5 right-9" />
      </DialogContent>
    </Dialog>
  );
}
