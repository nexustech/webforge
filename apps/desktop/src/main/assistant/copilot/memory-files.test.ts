import { describe, expect, it } from "vitest";
import { memoryFiles } from "./memory-files.js";

describe("a session's files in memory (6.37c)", () => {
  it("are read as they were written, by either kind of path", async () => {
    const files = memoryFiles();
    await files.writeFile("/state/a/events.jsonl", "one\n");
    await files.appendFile("\\state\\a\\events.jsonl", "twé\n");
    await files.appendFile("/state/new.txt", "x");
    expect(await files.readFile("/state/a/events.jsonl")).toBe("one\ntwé\n");
    expect(await files.stat("/state/a/events.jsonl")).toMatchObject({
      isFile: true,
      isDirectory: false,
      size: 9,
    });
    expect(await files.readFile("/state/new.txt")).toBe("x");
  });

  it("are in folders, made or not", async () => {
    const files = memoryFiles();
    await files.mkdir("/state/empty/", true);
    await files.writeFile("/state/a/b.txt", "b");
    expect((await files.readdir("/state")).sort()).toEqual(["a", "empty"]);
    expect(await files.readdirWithTypes("/state/a")).toEqual([{ name: "b.txt", type: "file" }]);
    expect(await files.readdir("/state/empty")).toEqual([]);
    expect(await files.stat("/state/a")).toMatchObject({ isDirectory: true, size: 0 });
    for (const path of ["/state", "/state/a", "/state/empty", "/state/a/b.txt"]) {
      expect(await files.exists(path), path).toBe(true);
    }
    // A name that starts another's isn't its folder.
    expect(await files.exists("/state/a/b")).toBe(false);
  });

  it("move, and go", async () => {
    const files = memoryFiles();
    await files.writeFile("/state/a.tmp", "a");
    await files.rename("/state/a.tmp", "/state/a");
    expect(await files.exists("/state/a.tmp")).toBe(false);
    expect(await files.readFile("/state/a")).toBe("a");
    await files.mkdir("/state/d/e", true);
    await files.writeFile("/state/d/e/f", "f");
    await files.rm("/state/d", true, false);
    expect(await files.readdir("/state")).toEqual(["a"]);
    await files.rm("/state/d", true, true);
  });

  it("say what isn't there as a disk does", async () => {
    const files = memoryFiles();
    const missing = expect.objectContaining({ code: "ENOENT" });
    await expect(files.readFile("/none")).rejects.toEqual(missing);
    await expect(files.stat("/none")).rejects.toEqual(missing);
    await expect(files.readdir("/none")).rejects.toEqual(missing);
    await expect(files.rename("/none", "/some")).rejects.toEqual(missing);
    await expect(files.rm("/none", false, false)).rejects.toEqual(missing);
  });
});
