import { DEFAULT_THEME } from "@webforge/model";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { appChannels } from "../shared/ipc/app.js";
import { canvasChannels } from "../shared/ipc/canvas.js";
import { clipboardChannels } from "../shared/ipc/clipboard.js";
import type { ImplOf, IpcChannels } from "../shared/ipc-api.js";
import { fakeIpc, TEST_APP_URL } from "./fake-ipc.test-helper.js";
import { firstUse } from "./first-use.js";
import { IPC_FAILED, registerDomain, registerDomainAtFirstUse } from "./ipc.js";

/**
 * These tests are of the registration itself, so each passes it a sender check of its own: the
 * app's page only, which `fakeIpc()`'s typed `invoke` calls from (#1981).
 */
const isTrusted = (url: string) => url === TEST_APP_URL;
const appInfo = { name: "Webforge", version: "1.0.0" };

describe("a registered call", () => {
  it("returns the validated response to a trusted sender", async () => {
    const { ipc, invoke } = fakeIpc();
    registerDomain(ipc, isTrusted, { getInfo: appChannels.getInfo }, { getInfo: () => appInfo });

    await expect(invoke(appChannels.getInfo)).resolves.toEqual(appInfo);
  });

  it("rejects calls from untrusted frames without running the handler", async () => {
    const { ipc, invokeFrom } = fakeIpc();
    const impl = vi.fn(() => appInfo);
    registerDomain(ipc, isTrusted, { getInfo: appChannels.getInfo }, { getInfo: impl });

    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await expect(invokeFrom("https://example.com/", appChannels.getInfo)).rejects.toThrow(
      IPC_FAILED,
    );
    expect(log).toHaveBeenCalledWith(
      "Webforge refused an IPC call from an untrusted frame (channel=app:get-info)",
    );
    log.mockRestore();
    expect(impl).not.toHaveBeenCalled();
  });

  it("rejects requests that do not match the contract", async () => {
    const { ipc, invokeRaw } = fakeIpc();
    registerDomain(ipc, isTrusted, { getInfo: appChannels.getInfo }, { getInfo: () => appInfo });

    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    // Zod's message would describe what was sent: only the fixed message crosses (R4).
    // A request the contract refuses, sent as it is.
    const failure = await invokeRaw(appChannels.getInfo, "/home/rosa/x").catch(
      (error: unknown) => error,
    );
    expect((failure as Error).message).toBe(IPC_FAILED);
    expect(log).toHaveBeenCalledWith(
      "Webforge refused an invalid IPC request (channel=app:get-info)",
    );
    expect(JSON.stringify(log.mock.calls)).not.toContain("/home/rosa");
    log.mockRestore();
  });

  it("rejects responses that do not match the contract", async () => {
    const { ipc, invoke } = fakeIpc();
    registerDomain(
      ipc,
      isTrusted,
      { getInfo: appChannels.getInfo },
      { getInfo: () => ({ name: "", version: "1.0.0" }) },
    );

    await expect(invoke(appChannels.getInfo)).rejects.toThrow(IPC_FAILED);
  });
});

describe("a failed call (R4, #237)", () => {
  const PATH = "/home/rosa/Sites/Bakery";
  /** A Node fs error, which names the path it failed on. */
  const fsError = () =>
    Object.assign(new Error(`EACCES: permission denied, mkdir '${PATH}/crash-reports'`), {
      code: "EACCES",
      path: PATH,
    });

  it("never passes an error's own message or a path to the renderer, and logs only its kind", async () => {
    const { ipc, invoke } = fakeIpc();
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    registerDomain(
      ipc,
      isTrusted,
      { getInfo: appChannels.getInfo },
      {
        getInfo: () => {
          throw fsError();
        },
      },
    );

    const failure = await invoke(appChannels.getInfo).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toBe(IPC_FAILED);
    expect(String(failure)).not.toContain(PATH);
    expect(log).toHaveBeenCalledExactlyOnceWith(
      "Webforge IPC call failed (channel=app:get-info, code=Error EACCES)",
    );
    expect(JSON.stringify(log.mock.calls)).not.toContain(PATH);
    log.mockRestore();
  });

  it("answers with the contract's failed shape where it has one", async () => {
    const { ipc, invoke } = fakeIpc();
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const fail = async () => {
      throw fsError();
    };
    // Each call alone, as a domain of one.
    registerDomain(ipc, isTrusted, { read: clipboardChannels.read }, { read: fail });
    registerDomain(
      ipc,
      isTrusted,
      { classCatalogue: canvasChannels.classCatalogue },
      { classCatalogue: fail },
    );
    registerDomain(ipc, isTrusted, { compileCss: canvasChannels.compileCss }, { compileCss: fail });

    await expect(
      invoke(
        clipboardChannels.read,
        "9b2f6c1e-4d3a-4f7b-8e21-5c6d7a8b9c0d",
        "5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b1a",
      ),
    ).resolves.toEqual({
      status: "failed",
      reason: "unknown",
    });
    // A contract whose failed answer has no reason.
    await expect(invoke(canvasChannels.classCatalogue, DEFAULT_THEME)).resolves.toEqual({
      status: "failed",
    });
    // One that says whether to try again (#2595): a handler that threw would throw again.
    const request = { theme: DEFAULT_THEME, candidates: [] };
    await expect(invoke(canvasChannels.compileCss, request)).resolves.toEqual({
      status: "failed",
      retry: false,
    });
    expect(JSON.stringify(log.mock.calls)).not.toContain(PATH);
    log.mockRestore();
  });

  it("logs a thrown value that isn't an Error by its type only", async () => {
    const { ipc, invoke } = fakeIpc();
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    registerDomain(
      ipc,
      isTrusted,
      { getInfo: appChannels.getInfo },
      {
        getInfo: () => {
          throw PATH;
        },
      },
    );

    await expect(invoke(appChannels.getInfo)).rejects.toThrow(IPC_FAILED);
    expect(log).toHaveBeenCalledWith(
      "Webforge IPC call failed (channel=app:get-info, code=string)",
    );
    log.mockRestore();
  });
});

/** A domain of the tests' own (#1987): one call that answers, and one that answers `null`. */
const testChannels = {
  echo: { channel: "test:echo", request: z.tuple([z.string().max(10)]), response: z.string() },
  forget: { channel: "test:forget", request: z.tuple([]), response: z.null() },
} as const satisfies IpcChannels;

describe("registerDomain (#1987)", () => {
  it("registers each of a domain's calls, and answers null for a handler that gives back nothing", async () => {
    const { ipc, invoke, channels } = fakeIpc();
    const forget = vi.fn(async () => undefined);
    registerDomain(ipc, isTrusted, testChannels, { echo: (text) => `${text}!`, forget });

    expect(channels()).toEqual(["test:echo", "test:forget"]);
    await expect(invoke(testChannels.echo, "hi")).resolves.toBe("hi!");
    await expect(invoke(testChannels.forget)).resolves.toBeNull();
    expect(forget).toHaveBeenCalledOnce();
  });

  it("refuses another frame and a request outside the contract, as every call is", async () => {
    const { ipc, invokeFrom, invokeRaw } = fakeIpc();
    const echo = vi.fn((text: string) => text);
    registerDomain(ipc, isTrusted, testChannels, { echo, forget: () => undefined });

    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await expect(invokeFrom("https://example.com/", testChannels.echo, "hi")).rejects.toThrow(
      IPC_FAILED,
    );
    await expect(invokeRaw(testChannels.echo, "far too long a text")).rejects.toThrow(IPC_FAILED);
    log.mockRestore();
    expect(echo).not.toHaveBeenCalled();
  });

  it("takes a handler for every call, each typed by its entry: one left out or mistyped fails to compile", () => {
    // Each on a fake of its own, as `fakeIpc()` refuses a second handler for a channel.
    // @ts-expect-error: `forget` has no handler.
    registerDomain(fakeIpc().ipc, isTrusted, testChannels, { echo: (text) => text });
    registerDomain(fakeIpc().ipc, isTrusted, testChannels, {
      // @ts-expect-error: `echo` answers a string, not a number.
      echo: () => 1,
      forget: () => undefined,
    });
    // A preprocessed response's input type is `unknown`: a handler is checked against its parsed
    // type, so it can't answer anything at all.
    const preprocessed = {
      text: {
        channel: "test:text",
        request: z.tuple([]),
        response: z.preprocess((value) => value, z.string()),
      },
    } as const satisfies IpcChannels;
    // @ts-expect-error: the parsed answer is a string, so a number doesn't do.
    registerDomain(fakeIpc().ipc, isTrusted, preprocessed, { text: () => 1 });
    // A literal answer keeps its literal type: with the domain inferred from the handlers too, it
    // would widen (`status: string`) and not match its response.
    const answered = {
      answer: {
        channel: "test:answer",
        request: z.tuple([]),
        response: z.object({ status: z.enum(["done", "failed"]) }),
      },
    } as const satisfies IpcChannels;
    registerDomain(fakeIpc().ipc, isTrusted, answered, { answer: () => ({ status: "failed" }) });
  });
});

describe("registerDomainAtFirstUse (#2884)", () => {
  /** The test domain with a `load` the test settles, and the calls its handlers ran, in order. */
  function setUp() {
    const loads: PromiseWithResolvers<ImplOf<typeof testChannels>>[] = [];
    const ran: string[] = [];
    const fake = fakeIpc();
    const used = firstUse(() => {
      const next = Promise.withResolvers<ImplOf<typeof testChannels>>();
      loads.push(next);
      return next.promise;
    });
    registerDomainAtFirstUse(fake.ipc, isTrusted, testChannels, used);
    const impl = {
      echo: (text: string) => {
        ran.push(text);
        return `${text}!`;
      },
      forget: () => {
        ran.push("forget");
      },
    };
    return { ...fake, loads, ran, impl };
  }

  it("loads nothing as it registers, nor for a refused call", async () => {
    const { channels, invokeFrom, invokeRaw, loads } = setUp();
    expect(channels()).toEqual(["test:echo", "test:forget"]);
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await expect(invokeFrom("https://example.com/", testChannels.echo, "hi")).rejects.toThrow(
      IPC_FAILED,
    );
    await expect(invokeRaw(testChannels.echo, "far too long a text")).rejects.toThrow(IPC_FAILED);
    log.mockRestore();
    expect(loads).toHaveLength(0);
  });

  it("runs the calls that waited in the order they came", async () => {
    const { invoke, loads, ran, impl } = setUp();
    const both = Promise.all([invoke(testChannels.echo, "hi"), invoke(testChannels.forget)]);
    expect(loads).toHaveLength(1);
    for (const load of loads) load.resolve(impl);
    expect(await both).toEqual(["hi!", null]);
    expect(ran).toEqual(["hi", "forget"]);
  });

  it("logs a load that failed by its call, and answers as a failed handler", async () => {
    const { invoke, loads, impl } = setUp();
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const failing = invoke(testChannels.echo, "hi");
    loads[0]?.reject(new Error("No file at /home/rosa"));
    await expect(failing).rejects.toThrow(IPC_FAILED);
    expect(log).toHaveBeenCalledOnce();
    expect(String(log.mock.calls[0])).toContain("channel=test:echo");
    expect(String(log.mock.calls[0])).not.toContain("rosa");
    log.mockRestore();

    const next = invoke(testChannels.echo, "again");
    loads[1]?.resolve(impl);
    await expect(next).resolves.toBe("again!");
  });
});
