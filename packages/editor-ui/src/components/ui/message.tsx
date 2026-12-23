import { type MessageKey, messageParts, type ParamsOf } from "@webforge/i18n";
import { Fragment, type ReactNode } from "react";

/**
 * The message for `k` with an element in it where a string can't go, in the words' own order
 * (#1754): "See {link} before you visit." with `parts={{ link: <a>…</a> }}`. One message, so a
 * language puts the link where its sentence needs it; never the words around it as keys of their
 * own. Each of the message's placeholders is given, as `t`'s params are.
 */
export function Message<K extends MessageKey>({
  k,
  parts,
}: {
  readonly k: K;
  readonly parts: Readonly<Record<ParamsOf<K>, ReactNode>>;
}) {
  const filled: Readonly<Record<string, ReactNode>> = parts;
  // A placeholder can come twice in a message: each one's key counts which time it is.
  const seen = new Map<string, number>();
  return (
    <>
      {messageParts(k).map((part) => {
        if ("text" in part) return part.text;
        const time = (seen.get(part.placeholder) ?? 0) + 1;
        seen.set(part.placeholder, time);
        return <Fragment key={`${part.placeholder}/${time}`}>{filled[part.placeholder]}</Fragment>;
      })}
    </>
  );
}
