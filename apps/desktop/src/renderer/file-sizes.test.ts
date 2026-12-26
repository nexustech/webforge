import { formatFileSize, t } from "@webforge/i18n";
import { createSite, type MediaId } from "@webforge/model";
import type { Finding } from "@webforge/site-check";
import { siteLibrary } from "@webforge/site-components";
import { describe, expect, it } from "vitest";
import { MAX_MEDIA_BYTES } from "../shared/ipc/media.js";
import type { ExportResult } from "../shared/ipc-contract.js";
import { exportReport } from "./export/export-command.js";
import { documentFacts } from "./media/document-types.js";
import { describeDetail } from "./site-check/describe.js";

// One file, one size (#1732; UI rules §8.1, two places that report the same thing agree): Media,
// Site Check and the export report each wrote sizes their own way, so one file read as 1.4 MB in
// one and 1.5 MB in another, or "kB" beside "KB". They all use `formatFileSize` now, and
// `../file-sizes.test.ts` keeps it the only one.

const BYTES = 1_450_000;

describe("file sizes (#1732)", () => {
  it("gives the same text for the same bytes in Media, Site Check and the export report", () => {
    const media = documentFacts({
      id: "prices" as MediaId,
      hash: "b".repeat(64),
      name: "prices",
      fileName: "prices.pdf",
      kind: "file",
      mimeType: "application/pdf",
      size: BYTES,
    });
    const finding: Finding = {
      key: "k",
      place: { kind: "theme", setting: "colors.primary" },
      values: { bytes: BYTES },
    };
    const exported: Extract<ExportResult, { status: "exported" }> = {
      status: "exported",
      format: "folder",
      name: "my-site",
      location: "/sites/my-site",
      pages: 1,
      files: 1,
      bytes: BYTES,
      warnings: [],
      warningCount: 0,
    };
    const site = createSite({
      name: "Bakery",
      language: "en",
      homeTitle: "Home",
      notFoundTitle: "Not found",
    });

    expect(media).toBe("PDF file, 1.5 MB");
    expect(describeDetail(finding, site, siteLibrary, false)).toBe("1.5 MB");
    expect(exportReport(exported, site).summary).toContain("Size: 1.5 MB");
  });

  it("says Media's limit as the limit is, in its too-large message (#1775)", () => {
    // The message's words hold the size; this keeps them and the limit the same.
    expect(t("site.media.rejected.tooLarge", { name: "photo.jpg" })).toContain(
      formatFileSize(MAX_MEDIA_BYTES),
    );
  });
});
