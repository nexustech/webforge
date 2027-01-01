import { Button, cn, ErrorText } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";

/**
 * In place of a list that couldn't be read (#3162): says so, with *Try Again*, as an empty one
 * looks as if there were none.
 */
export function UnreadLine({
  message,
  onReadAgain,
  className,
}: {
  readonly message: string;
  readonly onReadAgain: () => void;
  readonly className?: string | undefined;
}) {
  return (
    <div className={cn("flex items-start gap-2 text-xs", className)}>
      <ErrorText role="alert" className="min-w-0 flex-1 py-1" message={message} />
      <Button type="button" size="sm" variant="outline" onClick={onReadAgain}>
        {t("app.readAgain")}
      </Button>
    </div>
  );
}
