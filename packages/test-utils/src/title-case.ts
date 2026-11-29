/**
 * The short joining words T5 keeps in lower case inside a name, unless one belongs to the verb
 * (_Zoom In Interface_), so either case passes there (`research/product/01-terminology.md`).
 */
const JOINING = new Set([
  "a",
  "an",
  "the",
  "and",
  "but",
  "or",
  "nor",
  "for",
  "so",
  "yet",
  "on",
  "at",
  "to",
  "from",
  "by",
  "of",
  "in",
  "as",
  "with",
  "into",
  "onto",
  "per",
  "via",
]);

/**
 * The first word of `label` that breaks T5's Title Case for menu items, dialog titles and buttons,
 * or `undefined` when none does (#1457). Every word starts with a capital, but a short joining word
 * inside the name, which may be either. A note after a colon is sentence case, so isn't checked
 * ("Copy: hold while dragging"), nor is a word that starts with no letter (`{name}`, `…`, `“Home”`).
 * Only a word's first letter is checked: T5 says nothing of the part after a hyphen, where
 * "Non-Breaking" and "Built-in" may both be right.
 */
export function notTitleCase(label: string): string | undefined {
  const name = label.split(":")[0] ?? "";
  const words = name.split(/\s+/).filter((word) => word !== "");
  return words.find((word, index) => {
    const first = word[0] ?? "";
    if (first.toLowerCase() === first.toUpperCase()) return false;
    const inside = index > 0 && index < words.length - 1;
    if (inside && JOINING.has(word.toLowerCase())) return false;
    return first !== first.toUpperCase();
  });
}
