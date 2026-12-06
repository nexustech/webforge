// Security review packaging-1 (S5) and packaging-2 (S15) (docs/reviews/2026-10-30-security-review.md),
// restored by #652 and #655: the fuses as electron-builder.yml sets them. e2e/packaged reads them
// from the packaged executable too.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const config = readFileSync(
  fileURLToPath(new URL("../../electron-builder.yml", import.meta.url)),
  "utf8",
);

/** The electronFuses block of electron-builder.yml, as key: value pairs. */
function fuses(): Record<string, string> {
  const block = /^electronFuses:\n((?:[ \t]+.*\n|[ \t]*#.*\n|\n)*)/m.exec(config)?.[1] ?? "";
  const entries: Record<string, string> = {};
  for (const line of block.split("\n")) {
    const match = /^\s+([A-Za-z]+):\s*(\S+)/.exec(line);
    if (match?.[1] !== undefined && match[2] !== undefined) entries[match[1]] = match[2];
  }
  return entries;
}

// Spec §3 Fuses, as electron-builder.yml should set them: the secure state.
const required: Record<string, boolean> = {
  runAsNode: false,
  enableCookieEncryption: true,
  enableNodeOptionsEnvironmentVariable: false,
  enableNodeCliInspectArguments: false,
  enableEmbeddedAsarIntegrityValidation: true,
  onlyLoadAppFromAsar: true,
  grantFileProtocolExtraPrivileges: false,
};

describe("security review packaging-1: the packaged app loads from webforge-app://", () => {
  it("parses the fuse block", () => {
    expect(fuses().runAsNode).toBe("false");
  });

  it("turns off the extra file:// privileges (fetch of any file:// URL from the renderer)", () => {
    expect(fuses().grantFileProtocolExtraPrivileges).toBe("false");
  });
});

describe("security review packaging-2: every fuse in its secure state", () => {
  it.each(Object.entries(required))("sets %s to %s", (key, value) => {
    expect(fuses()[key]).toBe(String(value));
  });
});
