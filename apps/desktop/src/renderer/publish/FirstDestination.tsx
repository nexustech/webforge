import { ChoiceCard } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import type { PublishDestination } from "@webforge/model";
import { useEffect, useId, useRef } from "react";
import { useHelpAt } from "../help/index.js";

/** An answer to "Where is your website hosted?": a kind of destination, or none yet. */
export type FirstAnswer = PublishDestination["kind"] | "none";

/** The answer chosen as the question opens: the usual one, a web host (UR-10, #1750). */
export const USUAL_FIRST_ANSWER: FirstAnswer = "file-transfer";

/**
 * A site's first publish destination (#1014, product owner): "Where is your website hosted?", one
 * card for each answer in place of an empty list, the usual one chosen from the start with no
 * "Recommended" label (UR-10, #1750). Next, or Enter, goes on with the chosen one: a web host with a
 * control panel opens its form (the connection inside it, FTPS to start); Netlify, where it's
 * offered, its own; and "I don't have a host yet" Help on choosing one, where Help can open. The
 * dialog's footer holds Next, which submits this form by its `id`.
 */
export function FirstDestination({
  id,
  netlify,
  chosen,
  onChoose,
  onAdd,
}: {
  /** The form's id, for the dialog's Next. */
  readonly id: string;
  /** Whether Netlify is offered. */
  readonly netlify: boolean;
  readonly chosen: FirstAnswer;
  readonly onChoose: (answer: FirstAnswer) => void;
  readonly onAdd: (kind: PublishDestination["kind"]) => void;
}) {
  const choosingHost = useHelpAt("publish.choosingHost");
  const name = useId();
  // The chosen card has the focus as the cards appear: the dialog opened before the list was read,
  // with its focus on Close. Enter then goes on, and the arrows choose another.
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => first.current?.focus(), []);
  // Netlify, or Help, may not be offered: then the usual answer is.
  const shown =
    (chosen === "netlify" && !netlify) || (chosen === "none" && choosingHost === undefined)
      ? USUAL_FIRST_ANSWER
      : chosen;
  const card = (answer: FirstAnswer, title: string, description: string) => (
    <ChoiceCard
      key={answer}
      {...(shown === answer ? { ref: first } : {})}
      name={name}
      value={answer}
      title={title}
      description={description}
      checked={shown === answer}
      onChoose={() => onChoose(answer)}
      marks={answer === "none" ? {} : { "data-first-destination": answer }}
    />
  );
  return (
    <form
      id={id}
      className="grid gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (shown === "none") choosingHost?.();
        else onAdd(shown);
      }}
    >
      <fieldset className="m-0 grid gap-2 border-0 p-0">
        <legend id={`${id}-question`} className="mb-2 p-0 text-sm font-medium">
          {t("publish.first.question")}
        </legend>
        {card(
          "file-transfer",
          t("publish.first.fileTransfer"),
          t("publish.first.fileTransfer.description"),
        )}
        {netlify
          ? card("netlify", t("publish.first.netlify"), t("publish.first.netlify.description"))
          : null}
        {choosingHost === undefined
          ? null
          : card("none", t("publish.first.none"), t("publish.first.none.description"))}
      </fieldset>
    </form>
  );
}
