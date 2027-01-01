import { describe, expect, it } from "vitest";
import type { ProjectFailureReason } from "./ipc-contract.js";
import { openFailureMessage } from "./open-failure.js";

describe("openFailureMessage", () => {
  it.each<[ProjectFailureReason, string]>([
    ["not-a-project", "This file isn't a Webforge site. Choose a file ending in .wforge."],
    [
      "corrupt",
      "This site file is damaged and can't be opened. Choose another file, or a copy of the site you saved.",
    ],
    [
      "unexpected-schema",
      "This site file is damaged and can't be opened. Choose another file, or a copy of the site you saved.",
    ],
    [
      "no-readable-backup",
      "This site file is damaged, and none of the backups Webforge has of it can be opened. The file hasn't been changed. Choose another file, or a copy of the site you saved.",
    ],
    [
      "backup-needs-update",
      "This site file is damaged. Webforge has a backup of it, but it was saved by a newer version of Webforge. The file hasn't been changed. Update Webforge, then open the site again to restore the backup.",
    ],
    [
      "unreadable",
      "This version of Webforge can't open this site, and found no backup of it that it can open. The site's file hasn't been changed. Update Webforge if you can, or report it from Help › Report a Problem.",
    ],
    [
      "newer-format",
      "This site was saved by a newer version of Webforge. Update Webforge to open it.",
    ],
    [
      "not-found",
      "The site file is no longer there, perhaps moved or deleted. Find it, then choose Open a Site… to open it.",
    ],
    [
      "too-large",
      "This ZIP file is too large for Webforge to open. Open the site's own .wforge file instead, or ask whoever sent the ZIP for it.",
    ],
    ["unknown", "Webforge couldn't open the site. Try again, or restart Webforge first."],
  ])("explains %s", (reason, message) => {
    expect(openFailureMessage({ reason })).toBe(message);
  });

  it("says a new site wasn't made, or where its file is when that was saved (#3162)", () => {
    expect(openFailureMessage({ reason: "not-made" })).toBe(
      "Webforge couldn't make your site. Try again, or save it in another folder.",
    );
    const made = { fileName: "Bakery.wforge", folder: "Documents" };
    expect(openFailureMessage({ reason: "not-made", made })).toBe(
      "Webforge saved your site as “Bakery.wforge” in Documents, but couldn't open it. Choose Open a Site… to try again.",
    );
    // Saved on a drive itself, which has no folder to name.
    expect(openFailureMessage({ reason: "not-made", made: { ...made, folder: "" } })).toBe(
      "Webforge saved your site as “Bakery.wforge”, but couldn't open it. Choose Open a Site… to try again.",
    );
  });
});
