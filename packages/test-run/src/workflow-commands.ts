// GitHub Actions' workflow commands: a line of a job's log it turns into a note on the run's page.
// It imports nothing, so Playwright's tests and a script Node runs directly can both take it.

/** A workflow command's message, escaped as GitHub Actions needs: `%`, carriage returns, line breaks. */
function escapeData(text: string): string {
  return text.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");
}

/** A workflow command's property, such as a title: as its message, and `:` and `,` too. */
function escapeProperty(text: string): string {
  return escapeData(text).replaceAll(":", "%3A").replaceAll(",", "%2C");
}

/**
 * A GitHub Actions workflow command, which the job's log turns into an error, warning or notice on
 * the run's summary page: `::warning title=…::…`, each part escaped as the command needs, so its
 * percents and lines survive (#2563). Printed anywhere else, it's a line of the log.
 */
export function workflowCommand(
  kind: "error" | "warning" | "notice",
  title: string,
  message: string,
): string {
  return `::${kind} title=${escapeProperty(title)}::${escapeData(message)}`;
}
