import { join } from "node:path";
import { WebforgeError } from "@webforge/errors";
import { z } from "zod";
import { createJsonStore } from "./json-store.js";

// Publish credentials (Netlify tokens, FTP passwords): never in the `.wforge` file, which may be
// shared (research 08, architecture §9). Each secret is encrypted with Electron's safeStorage,
// whose key the OS keeps (Windows DPAPI, macOS Keychain), and the encrypted bytes are kept in
// one file in the app's user-data folder, keyed by what the secret is for (`publish/…`, `mcp/…`).

/**
 * The part of Electron's `safeStorage` the store uses, its asynchronous calls (Electron 45
 * deprecates the others, and 46 removes them); injectable for tests.
 */
export type SecretCipher = {
  isEncryptionAvailable(): Promise<boolean>;
  encryptString(plainText: string): Promise<Buffer>;
  /** The text, and whether to encrypt it again: the OS's key has changed since it was. */
  decryptString(
    encrypted: Buffer,
  ): Promise<{ readonly result: string; readonly shouldReEncrypt: boolean }>;
};

/** Why a secret could not be saved. */
type CredentialErrorCode = "encryption-unavailable" | "read-failed" | "write-failed";

/** Saving a secret failed; nothing was stored in plain text. */
export class CredentialError extends WebforgeError<CredentialErrorCode> {
  override readonly name = "CredentialError";

  constructor(code: CredentialErrorCode, message: string, options?: ErrorOptions) {
    super(code, message, options);
  }
}

/** Secrets by key, encrypted. */
export type CredentialStore = {
  /** The secret, or `null` if there is none or it can't be read or decrypted. */
  get(key: string): Promise<string | null>;
  /** Encrypts and saves `secret`; throws {@link CredentialError} rather than store it unencrypted. */
  set(key: string, secret: string): Promise<void>;
  delete(key: string): Promise<void>;
};

/**
 * The credential store kept in a file: it can also say whether a secret is kept under `key`,
 * whether or not it can be decrypted (#2653), and throws if the file can't be read.
 */
export type FileCredentialStore = CredentialStore & {
  has(key: string): Promise<boolean>;
  /**
   * The keys that start with `prefix` and have a secret kept, whether or not it can be decrypted
   * (#2865); throws if the file can't be read.
   */
  names(prefix: string): Promise<string[]>;
};

/**
 * The key of a publish destination's secret in a project (#666):
 * `publish/<projectId>/<destinationId>`. Namespaced, so the AI apps' keys
 * ({@link mcpCredentialKey}) can never meet a destination's.
 */
export function publishCredentialKey(projectId: string, destinationId: string): string {
  return `publish/${encodeURIComponent(projectId)}/${encodeURIComponent(destinationId)}`;
}

/** The key of an AI app's secret (F-AI-1, #666): `mcp/<appId>`. */
export function mcpCredentialKey(appId: string): string {
  return `mcp/${encodeURIComponent(appId)}`;
}

/**
 * What every key of the assistant's starts with. *Turn off* deletes all of them, one that only a
 * newer version knows included (#2865), so nothing else is kept under it.
 */
export const ASSISTANT_KEYS = "assistant/";

/**
 * The key of the assistant's provider key (6.9a, ADR 0026 §2): `assistant/openrouter`,
 * `assistant/server` for *Another server…*, or `assistant/copilot` for a GitHub sign-in's tokens
 * (6.37b). Namespaced, as the others are.
 */
export function assistantCredentialKey(provider: "openrouter" | "server" | "copilot"): string {
  return `${ASSISTANT_KEYS}${provider}`;
}

const fileSchema = z.object({
  version: z.literal(1),
  /** Key → base64 of the safeStorage-encrypted secret. */
  secrets: z.record(z.string(), z.string()),
});

type CredentialsFile = z.infer<typeof fileSchema>;

/**
 * A credential store kept in `file` (e.g. `<userData>/credentials.json`), through
 * {@link createJsonStore}: one read-modify-write at a time, so two saves can't lose each other's
 * changes. A file that won't parse is moved aside before a save, never written over, so a damaged
 * file costs no one their other secrets (#666). One that can't be opened now (locked by another
 * program, no permission) fails the save instead, for the same reason.
 */
export function createCredentialStore(file: string, cipher: SecretCipher): FileCredentialStore {
  const store = createJsonStore<CredentialsFile>(file, fileSchema, {
    empty: { version: 1, secrets: {} },
    onDamaged: "move-aside",
    // Owner-only where the OS supports it; the content is encrypted either way.
    mode: 0o600,
  });

  /** Applies `change` to the secrets, as a {@link CredentialError} when the file fails. */
  async function update(change: (secrets: Record<string, string>) => boolean): Promise<void> {
    let read = false;
    try {
      await store.update((current) => {
        read = true;
        const secrets = { ...current.secrets };
        return change(secrets) ? { version: 1, secrets } : undefined;
      });
    } catch (error) {
      throw read
        ? new CredentialError("write-failed", "The credentials file could not be saved", {
            cause: error,
          })
        : new CredentialError("read-failed", "The credentials file could not be read", {
            cause: error,
          });
    }
  }

  async function set(key: string, secret: string): Promise<void> {
    if (!(await cipher.isEncryptionAvailable())) {
      throw new CredentialError(
        "encryption-unavailable",
        "The operating system can't encrypt the secret, so it was not saved",
      );
    }
    const encrypted = (await cipher.encryptString(secret)).toString("base64");
    await update((secrets) => {
      secrets[key] = encrypted;
      return true;
    });
  }

  /**
   * Encrypts `secret` again with the OS's current key, in place of `was`, the encrypted secret it
   * was read from: unless the secret was changed or deleted since, which then stands.
   */
  async function reEncrypt(key: string, was: string, secret: string): Promise<void> {
    const encrypted = (await cipher.encryptString(secret)).toString("base64");
    await update((secrets) => {
      if (secrets[key] !== was) return false;
      secrets[key] = encrypted;
      return true;
    });
  }

  return {
    async get(key) {
      const secrets = await store.read().then(
        (current) => current.secrets,
        () => ({}) as Record<string, string>,
      );
      if (!Object.hasOwn(secrets, key)) return null;
      const stored = secrets[key] ?? "";
      let decrypted: Awaited<ReturnType<SecretCipher["decryptString"]>>;
      try {
        decrypted = await cipher.decryptString(Buffer.from(stored, "base64"));
      } catch {
        // Encrypted by another OS user or machine, or the OS key changed.
        return null;
      }
      // Encrypted with a key the OS has since replaced: kept again with the new one, if it can be.
      // A failure leaves it as it was, still readable.
      if (decrypted.shouldReEncrypt) {
        await reEncrypt(key, stored, decrypted.result).catch(() => undefined);
      }
      return decrypted.result;
    },
    has: async (key) => Object.hasOwn((await store.read()).secrets, key),
    names: async (prefix) =>
      Object.keys((await store.read()).secrets).filter((key) => key.startsWith(prefix)),
    set,
    delete: (key) =>
      update((secrets) => {
        if (!Object.hasOwn(secrets, key)) return false;
        delete secrets[key];
        return true;
      }),
  };
}

/** The parts of Electron's `safeStorage` the app's credential store uses. */
type KeychainCipher = {
  isAsyncEncryptionAvailable(): Promise<boolean>;
  encryptStringAsync(text: string): Promise<Buffer>;
  decryptStringAsync(encrypted: Buffer): Promise<{ result: string; shouldReEncrypt: boolean }>;
};

/**
 * The app's credential store (#666, 4.4a), `credentials.json` in `userData`, encrypted with the
 * OS's keychain through Electron's `safeStorage` (Windows DPAPI, macOS Keychain), asked as each
 * secret is used.
 */
export function createKeychainCredentialStore(
  userData: string,
  safeStorage: KeychainCipher,
): FileCredentialStore {
  return createCredentialStore(join(userData, "credentials.json"), {
    isEncryptionAvailable: () => safeStorage.isAsyncEncryptionAvailable(),
    encryptString: (text) => safeStorage.encryptStringAsync(text),
    decryptString: (encrypted) => safeStorage.decryptStringAsync(encrypted),
  });
}
