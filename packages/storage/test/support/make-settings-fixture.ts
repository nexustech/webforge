import { rmSync } from "node:fs";
import { ProjectStore } from "../../src/index.js";

// Writes test/fixtures/settings.wforge: a site file with every setting of `META` given a value
// other than its default, which meta.test.ts reads back (#1992).
//
// The committed fixture was written by the named methods `readMeta` and `writeMeta` replaced
// (`writeEditorMode` and the rest, with main's storage at ab71e5aec, format 3), with these same
// values, to show the change stored nothing differently. Don't regenerate it for that file: write a
// new one with this script only when a format step changes what a setting's row holds, and say so
// in meta.test.ts. Its values must match `WRITTEN` there.
//   node --import ./packages/test-utils/src/resolve-ts.ts \
//     packages/storage/test/support/make-settings-fixture.ts <output path>

const output = process.argv[2];
if (output === undefined) {
  throw new Error("Usage: make-settings-fixture.ts <output.wforge>");
}
rmSync(output, { force: true });
const store = ProjectStore.create(output, { name: "Rosa's Bakery" });
store.writeMeta("editorMode", "content");
store.writeMeta("exportChoices", {
  format: "zip",
  minify: true,
  developerFiles: true,
  askWebAddress: false,
});
store.writeMeta("siteCheckIgnored", ["brokenLinks:page-1", "altText:media-2"]);
store.writeMeta("lastPublishedAt", "2026-12-08T10:00:00.000Z");
store.writeMeta("publishDestinations", [
  {
    id: "6f1c1b6e-8a3e-4c1e-9d55-2f5c1e0a7b10",
    name: "My host",
    kind: "file-transfer",
    settings: {
      protocol: "sftp",
      host: "ftp.example.com",
      user: "rosa",
      folder: "/www",
      signIn: "key",
    },
  },
]);
store.close();
