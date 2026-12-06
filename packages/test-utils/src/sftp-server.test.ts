import { rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import ssh2, { type SFTPWrapper, type Stats } from "ssh2";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startSftpServer } from "./sftp-server.js";

// The SFTP server publish's tests and the E2E suite share (#1977): what the E2E copy added to
// publish's, checked here, as the publisher's contract tests don't ask for them.

const USER = "rosa";
const PASSWORD = "test-only-password";

let server: Awaited<ReturnType<typeof startSftpServer>>;
let client: InstanceType<typeof ssh2.Client>;
let sftp: SFTPWrapper;

beforeAll(async () => {
  server = await startSftpServer({ user: USER, password: PASSWORD });
  writeFileSync(join(server.site, "index.html"), "<p>Hi</p>");
  client = new ssh2.Client();
  await new Promise<void>((resolve, reject) => {
    client
      .on("ready", () => resolve())
      .on("error", reject)
      .connect({ host: "127.0.0.1", port: server.port, username: USER, password: PASSWORD });
  });
  sftp = await new Promise<SFTPWrapper>((resolve, reject) => {
    client.sftp((error, wrapper) => (error ? reject(error) : resolve(wrapper)));
  });
}, 30_000);

afterAll(async () => {
  client.end();
  await server.stop();
});

/** What `call` answers: its stats, or the error's message. */
const answer = (call: (done: (error: Error | undefined, stats: Stats) => void) => void) =>
  new Promise<string>((resolve) => {
    call((error, stats) => resolve(error ? error.message : `size ${stats.size}`));
  });

describe("the shared SFTP server (#1977)", () => {
  it("answers LSTAT as STAT", async () => {
    const path = "/site/index.html";

    expect(await answer((done) => sftp.lstat(path, done))).toBe("size 9");
    expect(await answer((done) => sftp.stat(path, done))).toBe("size 9");
  });

  it("refuses a file above its folder, answering a failure rather than throwing", async () => {
    // A real file beside the server's folder, which a path with `..` would otherwise reach.
    const root = dirname(server.site);
    const outside = join(dirname(root), `${basename(root)}-outside.txt`);
    writeFileSync(outside, "secret");
    try {
      // Relative: an absolute path's `..` stops at the root as Node normalizes it.
      const above = `../${basename(outside)}`;

      expect(await answer((done) => sftp.stat(above, done))).not.toMatch(/^size/);
      await expect(
        new Promise<void>((resolve, reject) => {
          sftp.open(above, "r", (error) => (error ? reject(error) : resolve()));
        }),
      ).rejects.toThrow();
    } finally {
      rmSync(outside, { force: true });
    }
  });
});
