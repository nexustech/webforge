import type { SessionFsProvider } from "@microsoft/copilot-sdk";

/**
 * A session's files, kept in memory (6.37c, ADR 0030): the runtime writes the whole conversation to
 * one, so none of it reaches the disk, and it goes with the session.
 */
export function memoryFiles(): SessionFsProvider {
  const files = new Map<string, string>();
  const folders = new Set<string>();
  const at = new Date().toISOString();
  const plain = (path: string) => path.replaceAll("\\", "/").replace(/\/+$/, "");
  const missing = () => Object.assign(new Error("No such file"), { code: "ENOENT" });
  const inside = (path: string, folder: string) => path.startsWith(`${folder}/`);

  const text = (path: string): string => {
    const found = files.get(plain(path));
    if (found === undefined) throw missing();
    return found;
  };
  const isFolder = (path: string) =>
    folders.has(path) || [...files.keys(), ...folders].some((each) => inside(each, path));
  /** What `path` holds, each by its name. */
  const listed = (path: string): Map<string, "file" | "directory"> => {
    const folder = plain(path);
    if (!isFolder(folder)) throw missing();
    const names = new Map<string, "file" | "directory">();
    for (const each of [...folders, ...files.keys()]) {
      if (!inside(each, folder)) continue;
      const [name = "", ...rest] = each.slice(folder.length + 1).split("/");
      const file = rest.length === 0 && files.has(each);
      names.set(name, file ? "file" : "directory");
    }
    return names;
  };

  return {
    readFile: async (path) => text(path),
    writeFile: async (path, content) => {
      files.set(plain(path), content);
    },
    appendFile: async (path, content) => {
      files.set(plain(path), (files.get(plain(path)) ?? "") + content);
    },
    exists: async (path) => files.has(plain(path)) || isFolder(plain(path)),
    stat: async (path) => {
      const file = files.get(plain(path));
      if (file === undefined && !isFolder(plain(path))) throw missing();
      return {
        isFile: file !== undefined,
        isDirectory: file === undefined,
        size: file === undefined ? 0 : Buffer.byteLength(file),
        mtime: at,
        birthtime: at,
      };
    },
    mkdir: async (path) => {
      folders.add(plain(path));
    },
    readdir: async (path) => [...listed(path).keys()],
    readdirWithTypes: async (path) => [...listed(path)].map(([name, type]) => ({ name, type })),
    rm: async (path, _recursive, force) => {
      const gone = plain(path);
      if (!force && !files.has(gone) && !isFolder(gone)) throw missing();
      for (const each of [...files.keys()]) {
        if (each === gone || inside(each, gone)) files.delete(each);
      }
      for (const each of [...folders]) {
        if (each === gone || inside(each, gone)) folders.delete(each);
      }
    },
    rename: async (from, to) => {
      const content = text(from);
      files.delete(plain(from));
      files.set(plain(to), content);
    },
  };
}
