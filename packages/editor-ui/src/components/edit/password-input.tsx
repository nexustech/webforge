import { t } from "@webforge/i18n";
import { EyeIcon, EyeOffIcon } from "lucide-react";
import { type ComponentProps, useId, useState } from "react";
import { cn } from "../../lib/cn.js";
import { Button } from "../ui/button.js";
import { Input } from "../ui/input.js";

/** What a secret field holds, for its show button's words. */
export type SecretKind = "password" | "token" | "key" | "passphrase";

/** Props of {@link PasswordInput}: an `<input>`'s, but its type, which it sets. */
export type PasswordInputProps = Omit<ComponentProps<"input">, "type"> & {
  /** What it holds: "Show password", "Show token", "Show key" or "Show passphrase". */
  readonly what?: SecretKind;
  /** What it holds is on its way: hidden again as it goes, though it stays until it's taken. */
  readonly sending?: boolean;
};

/**
 * A field for a password, a token, a key or a passphrase (#1735; UI rules §9.1, WCAG 3.3.8): it
 * takes a paste, and a button inside it shows what was typed, or hides it again.
 *
 * - **The button is a toggle** (#1794): one name, "Show password", and `aria-pressed` saying
 *   whether it's on, which screen readers say themselves as it changes. Its tooltip is the same.
 * - **Hidden again once emptied:** as the assistant's key fields are after Save Key, so the next
 *   key pasted is hidden unasked. Hidden too each time it's drawn, so a dialog opened again starts
 *   hidden; whether it's shown is kept nowhere.
 * - **Hidden again as it's sent** (`sending`, #3085): a key kept in the field until it's saved
 *   isn't left on the screen.
 * - **Its value goes nowhere new:** never into the button's name or tooltip, never spell-checked.
 */
export function PasswordInput({
  what = "password",
  sending = false,
  className,
  id,
  disabled = false,
  ...props
}: PasswordInputProps) {
  const [shown, setShown] = useState(false);
  const ownId = useId();
  const inputId = id ?? ownId;
  const label = t(`ui.${what}.show`);
  // Emptied or sent since the last draw: hidden again, adjusted as it draws rather than in an
  // effect. Each apart: shown while it's sent, it's hidden once emptied.
  const empty = props.value === "";
  const [was, setWas] = useState({ empty, sending });
  if (empty !== was.empty || sending !== was.sending) {
    setWas({ empty, sending });
    if ((empty && !was.empty) || (sending && !was.sending)) setShown(false);
  }
  return (
    <div className="relative w-full min-w-0">
      <Input
        {...props}
        id={inputId}
        type={shown ? "text" : "password"}
        disabled={disabled}
        autoComplete="off"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        className={cn("pr-8", className)}
      />
      <Button
        variant="ghost"
        size="icon"
        // The field's whole height, the 24 px a target needs at every text size (#1181); its hover
        // fill kept inside a clear 1 px border, so the field's edge and corners show whole through
        // it, red with an error or not (#1794).
        className="absolute inset-y-0 right-0 h-auto rounded-l-none rounded-r-sm border border-transparent bg-clip-padding"
        aria-label={label}
        aria-pressed={shown}
        aria-controls={inputId}
        tooltip={label}
        // Available while the field is off too: showing what's there changes nothing.
        onClick={() => setShown((was) => !was)}
      >
        {shown ? <EyeOffIcon aria-hidden /> : <EyeIcon aria-hidden />}
      </Button>
    </div>
  );
}
