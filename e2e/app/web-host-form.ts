import type { Locator } from "@playwright/test";

/**
 * Fills in *Publish to your web host*'s form, `form`, for a test server on this computer, as
 * destination "Test host": signed in as "baker" with `password`, its site in `/site`.
 */
export async function fillTestHost(
  form: Locator,
  {
    connection,
    port,
    password,
    webAddress = "",
  }: {
    readonly connection: "ftp" | "sftp";
    readonly port: number;
    /** A made-up one: a test never touches a real credential. */
    readonly password: string;
    /**
     * None, though the form starts with Site Settings' (#1014): the live check then reaches no other
     * website.
     */
    readonly webAddress?: string;
  },
): Promise<void> {
  await form.getByLabel("Host", { exact: true }).fill("127.0.0.1");
  await form.getByLabel("User name", { exact: true }).fill("baker");
  await form.getByLabel("Password", { exact: true }).fill(password);
  // The rest is folded (#1172).
  await form.getByRole("button", { name: "More Options" }).click();
  await form.getByLabel("Connection", { exact: true }).selectOption(connection);
  // Asked, as plain FTP sends the password as it is.
  if (connection === "ftp") {
    await form.page().getByRole("button", { name: "Use Plain FTP Anyway" }).click();
  }
  await form.getByLabel("Port (optional)", { exact: true }).fill(String(port));
  await form.getByLabel("Folder", { exact: true }).fill("/site");
  await form.getByLabel("Name (optional)", { exact: true }).fill("Test host");
  await form.getByLabel("Web address (optional)", { exact: true }).fill(webAddress);
}
