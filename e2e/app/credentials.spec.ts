import { readFileSync } from "node:fs";
import { join } from "node:path";
import { needsKeychain } from "./launch.js";
import { expect, test } from "./test.js";

// Publish passwords and tokens are encrypted with Electron's safeStorage, whose key the OS keeps
// (ADR 0006: Windows DPAPI, macOS Keychain), and the credential store keeps the encrypted bytes in
// the user data. This checks the OS half on the release platforms (0.3): what one run encrypts,
// the next run, a new process, decrypts, with safeStorage's asynchronous calls, which the store
// uses (#843). That includes what Electron 44 and earlier saved with the synchronous ones, which
// Electron 46 removes. The store's own file handling is unit-tested.

/**
 * Whether Windows' safeStorage key is on disk, in the profile's `Local State` (DPAPI-encrypted, as
 * `os_crypt.encrypted_key`). Electron makes the key when the profile first starts and writes it
 * there about 10 s later, or when the app quits; a run that ends sooner can leave the next one
 * without it, and that one makes a new key (#678: a first run that lived 0.6 s on CI).
 */
function keyWritten(userDataDir: string): boolean {
  try {
    const state = JSON.parse(readFileSync(join(userDataDir, "Local State"), "utf8")) as {
      os_crypt?: { encrypted_key?: unknown };
    };
    return typeof state.os_crypt?.encrypted_key === "string";
  } catch {
    // Not written yet.
    return false;
  }
}

// The fixture's app (test.ts), on the start screen: each run on the test's own user data.
test.use({ launch: { site: false } });
// Skipped before the app starts where there's no keychain.
needsKeychain("Windows and macOS are the release platforms");

test("a secret encrypted by one run decrypts in the next, saved as before or now (safeStorage, 0.3, #843)", async ({
  app,
  relaunch,
}) => {
  // A made-up value: the test never touches a real credential.
  const secret = "test-only-ftp-password-ü";

  // Once Electron is ready: the launch doesn't wait for it, and safeStorage refuses before (#1875).
  const sealed = await app.evaluate(async ({ app: electronApp, safeStorage }, value) => {
    await electronApp.whenReady();
    if (!(await safeStorage.isAsyncEncryptionAvailable())) return null;
    return {
      now: (await safeStorage.encryptStringAsync(value)).toString("base64"),
      // As Electron 44 and earlier saved it: the synchronous call, still there until Electron 46.
      before: safeStorage.encryptString(value).toString("base64"),
    };
  }, secret);
  // The user data the fixture gave the app, where Windows keeps its key.
  const userData = await app.evaluate(({ app: electronApp }) => electronApp.getPath("userData"));
  // The key on disk first, as it is long before a person saves a password (#678); macOS keeps its
  // key in the Keychain instead.
  if (process.platform === "win32") {
    await expect
      .poll(() => keyWritten(userData), {
        message: "the safeStorage key is in Local State",
        timeout: 30_000,
      })
      .toBe(true);
  }
  await app.close();

  if (sealed === null) throw new Error("the OS can't encrypt");
  for (const base64 of [sealed.now, sealed.before]) {
    expect(Buffer.from(base64, "base64").toString("latin1")).not.toContain("test-only");
  }

  // The next run, a new process, on the same user data.
  const next = await relaunch();
  const opened = await next.app.evaluate(async ({ app: electronApp, safeStorage }, saved) => {
    await electronApp.whenReady();
    return Promise.all(
      [saved.now, saved.before].map(
        async (base64) =>
          (await safeStorage.decryptStringAsync(Buffer.from(base64, "base64"))).result,
      ),
    );
  }, sealed);

  expect(opened).toEqual([secret, secret]);
});
