import type { SecretCipher } from "./credential-store.js";

/**
 * A stand-in for Electron's `safeStorage` (#2357): reversible, and visibly not plain text, as each
 * secret is kept reversed behind `enc:`. `available` false is a computer without a keychain.
 */
export const reversingCipher = (available = true): SecretCipher => ({
  isEncryptionAvailable: async () => available,
  encryptString: async (text) => Buffer.from(`enc:${[...text].reverse().join("")}`),
  decryptString: async (data) => ({
    result: [...data.toString().slice(4)].reverse().join(""),
    shouldReEncrypt: false,
  }),
});
