/**
 * A stand-in for Electron's `safeStorage` (#2357): reversible, and visibly not plain text, as each
 * secret is kept reversed behind `enc:`. `available` false is a computer without a keychain.
 *
 * It names no type of `credential-store.ts`: only the tests and the files dependency-cruiser's
 * `publish-secrets-only-through-publish-secrets` allows may import it. `createCredentialStore`
 * checks it where a test passes it.
 */
export const reversingCipher = (available = true) => ({
  isEncryptionAvailable: async () => available,
  encryptString: async (text: string) => Buffer.from(`enc:${[...text].reverse().join("")}`),
  decryptString: async (data: Buffer) => ({
    result: [...data.toString().slice(4)].reverse().join(""),
    shouldReEncrypt: false,
  }),
});
