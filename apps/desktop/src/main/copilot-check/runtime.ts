// THE CHECK (#2865): never merges. The Copilot runtime, set up as 6.37c (#2866) sets it up, with
// what the check adds: our proxy, and every model request passed through our reader.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import {
  CopilotClient,
  type CopilotRequestHandler,
  RuntimeConnection,
  type SessionFsProvider,
} from "@microsoft/copilot-sdk";
import type { Hosts } from "./hosts.js";

/** Session files in memory (the trial's): no conversation is written to disk. */
export function memoryFiles(): SessionFsProvider {
  const files = new Map<string, string>();
  const folders = new Set<string>();
  const norm = (path: string) => path.replaceAll("\\", "/").replace(/\/+$/, "");
  const missing = () => Object.assign(new Error("not found"), { code: "ENOENT" });
  const now = new Date().toISOString();
  const list = (path: string) => {
    const under = `${norm(path)}/`;
    const found = new Map<string, "file" | "directory">();
    for (const file of files.keys()) {
      if (!file.startsWith(under)) continue;
      const [head = "", ...rest] = file.slice(under.length).split("/");
      found.set(head, rest.length > 0 ? "directory" : "file");
    }
    for (const folder of folders) {
      if (folder.startsWith(under)) {
        found.set(folder.slice(under.length).split("/")[0] ?? "", "directory");
      }
    }
    if (found.size === 0 && !folders.has(norm(path))) throw missing();
    return found;
  };
  const exists = async (path: string) => {
    const at = norm(path);
    return (
      files.has(at) || folders.has(at) || [...files.keys()].some((f) => f.startsWith(`${at}/`))
    );
  };
  return {
    readFile: async (path) => {
      const file = files.get(norm(path));
      if (file === undefined) throw missing();
      return file;
    },
    writeFile: async (path, content) => void files.set(norm(path), content),
    appendFile: async (path, content) =>
      void files.set(norm(path), (files.get(norm(path)) ?? "") + content),
    exists,
    stat: async (path) => {
      const file = files.get(norm(path));
      if (file === undefined && !(await exists(path))) throw missing();
      return {
        isFile: file !== undefined,
        isDirectory: file === undefined,
        size: file === undefined ? 0 : Buffer.byteLength(file),
        mtime: now,
        birthtime: now,
      };
    },
    mkdir: async (path) => void folders.add(norm(path)),
    readdir: async (path) => [...list(path).keys()],
    readdirWithTypes: async (path) => [...list(path)].map(([name, type]) => ({ name, type })),
    rm: async (path) => {
      const at = norm(path);
      for (const file of files.keys()) {
        if (file === at || file.startsWith(`${at}/`)) files.delete(file);
      }
      folders.delete(at);
    },
    rename: async (from, to) => {
      const file = files.get(norm(from));
      if (file === undefined) throw missing();
      files.delete(norm(from));
      files.set(norm(to), file);
    },
  };
}

export type RuntimeOptions = {
  readonly path: string;
  /** The run's folder: its home, user, cache, temp and work folders. */
  readonly run: string;
  readonly proxyPort: number;
  readonly hosts: Hosts;
  readonly handler: CopilotRequestHandler;
  /** A rehearsal's own certificate, for the made-up GitHub. */
  readonly certificate?: string;
};

export function createRuntime(options: RuntimeOptions): CopilotClient {
  const at = (name: string) => join(options.run, name);
  for (const each of ["home", "user", "cache", "temp", "work"]) {
    mkdirSync(at(each), { recursive: true });
  }
  const system: Record<string, string> = {};
  for (const key of ["SystemRoot", "SystemDrive", "windir", "ComSpec"]) {
    const value = process.env[key];
    if (value !== undefined) system[key] = value;
  }
  const proxy = `http://127.0.0.1:${options.proxyPort}`;
  return new CopilotClient({
    mode: "empty",
    runtime: RuntimeConnection.forSpawnedStdio({
      path: options.path,
      baseDirectory: at("home"),
      workingDirectory: at("work"),
      env: {
        ...system,
        PATH: join(process.env.SystemRoot ?? "C:\\Windows", "System32"),
        HOME: at("user"),
        USERPROFILE: at("user"),
        APPDATA: at("user"),
        LOCALAPPDATA: at("cache"),
        TEMP: at("temp"),
        TMP: at("temp"),
        COPILOT_TELEMETRY_DISABLED: "true",
        // For anything that doesn't ask `resolveProxy`.
        HTTPS_PROXY: proxy,
        HTTP_PROXY: proxy,
        ...(options.certificate === undefined
          ? {}
          : { NODE_EXTRA_CA_CERTS: options.certificate, SSL_CERT_FILE: options.certificate }),
      },
    }),
    github: { useLoggedInUser: false },
    observability: { logLevel: "none" },
    models: { requestHandler: options.handler },
    network: {
      scope: "runtime",
      resolveProxy: async ({ url }) => {
        options.hosts.add(URL.canParse(url) ? new URL(url).host : "", "asked");
        return `PROXY 127.0.0.1:${options.proxyPort}`;
      },
    },
    sessionFs: {
      initialCwd: at("work"),
      sessionStatePath: "/state",
      conventions: "windows",
    },
  });
}
