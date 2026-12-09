import { type KeyboardEvent, type Ref, useId } from "react";
import { cn } from "../../lib/cn.js";
import { choiceChipClass } from "./choice-chip.js";

/**
 * Goes on with a choice on Enter, as its form's button does: a radio doesn't submit its form by
 * itself in every browser. For a radio's `onKeyDown` (#1750).
 */
export function submitOnEnter(event: KeyboardEvent<HTMLInputElement>): void {
  if (event.key !== "Enter") return;
  const { form } = event.currentTarget;
  if (form === null) return;
  event.preventDefault();
  form.requestSubmit();
}

/**
 * One answer of a choice drawn as a card: a radio with a title and a line saying what it does or
 * needs (the quick start's Separate pages or One page, Publish's Where is your website hosted?,
 * #1750). The title names the radio and the line describes it, so a screen reader reads the
 * answer, then what it means. A click anywhere on the card chooses it, and the arrow keys move
 * between the cards of one `name`, as radios do; Enter submits the card's form, if it's in one. Give one of them `checked` from the start (UR-10).
 */
export function ChoiceCard({
  name,
  value,
  title,
  description,
  checked,
  onChoose,
  ref,
}: {
  /** The group's name: the cards of one choice share it. */
  readonly name: string;
  readonly value?: string;
  readonly title: string;
  readonly description: string;
  readonly checked: boolean;
  readonly onChoose: () => void;
  readonly ref?: Ref<HTMLInputElement>;
}) {
  const id = useId();
  return (
    <label
      // The chip look every choice shares (`choiceChipClass`), disabled states included (#1010),
      // in a card's own size and layout.
      className={cn(
        choiceChipClass(checked),
        "flex flex-col gap-0.5 px-3 py-2 text-sm",
        !checked && "hover:bg-hover",
      )}
    >
      <input
        ref={ref}
        type="radio"
        name={name}
        value={value}
        checked={checked}
        onChange={onChoose}
        onKeyDown={submitOnEnter}
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-description`}
        className="sr-only"
      />
      <span id={`${id}-title`} className="font-medium">
        {title}
      </span>
      <span id={`${id}-description`} className="text-xs text-muted-foreground">
        {description}
      </span>
    </label>
  );
}
