/**
 * Help that is one of `among`, in the room the tallest of them takes, so what's below stays put as
 * the value it's about changes (a field's `helpAmong`; Theme Studio's rows).
 */
export function HelpAmong({
  help,
  among,
}: {
  readonly help: string;
  readonly among: readonly string[];
}) {
  return (
    <div className="grid text-2xs text-muted-foreground *:col-start-1 *:row-start-1">
      <p>{help}</p>
      {/* Each drawn unseen in the same place, so the room is right at any width and text size, and
          by CSS, so it's no text of the page's. */}
      {among.map((line) => (
        <span
          key={line}
          aria-hidden
          data-line={line}
          className="invisible before:content-[attr(data-line)]"
        />
      ))}
    </div>
  );
}
