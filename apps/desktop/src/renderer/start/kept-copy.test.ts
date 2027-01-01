import { beforeEach, describe, expect, it, vi } from "vitest";
import type { KeptCopyInfo, SaveKeptCopyResult } from "../../shared/ipc/project.js";
import type { WindowContext } from "../editor/areas.js";
import { setFailureLog } from "../log.js";
import { COMMAND_IDS } from "../shell/command-ids.js";
import { createCommandRegistry } from "../shell/commands.js";
import { keptCopyArea } from "./area.js";
import { mainForTest } from "./say-while-slow.test-helper.js";

const toast = vi.hoisted(() =>
  Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), loading: vi.fn(), dismiss: vi.fn() }),
);
vi.mock("@webforge/editor-ui", async (original) => ({
  ...(await original<typeof import("@webforge/editor-ui")>()),
  toast,
}));
vi.mock("../storage/index.js", () => ({ siteSession: () => "opening-1" }));

beforeEach(() => vi.clearAllMocks());

const KEPT: KeptCopyInfo = {
  status: "kept",
  first: "0.1.0",
  last: "0.3.1",
  keptAt: "2026-11-27T10:00:00.000Z",
  size: 4,
};

/** The area registered against an API whose open site has `kept`, and its copy-kept event. */
function registered(kept: KeptCopyInfo, saved: SaveKeptCopyResult = { status: "canceled" }) {
  const commands = createCommandRegistry();
  let copyKept: () => void = () => undefined;
  const api = {
    project: {
      ...mainForTest(),
      keptCopy: vi.fn(async () => kept),
      saveKeptCopy: vi.fn(async () => saved),
    },
    app: {
      onCopyKept: (listener: () => void) => {
        copyKept = listener;
        return () => undefined;
      },
    },
  };
  const dispose = keptCopyArea.register({ api, commands } as unknown as WindowContext);
  const offered = () => commands.list().find((command) => command.id === COMMAND_IDS.saveKeptCopy);
  return { api, commands, dispose, offered, copyKept: () => copyKept() };
}

describe("File › Save the Copy from Before the Update… (#1525)", () => {
  it("isn't offered for a site without a copy", async () => {
    const { api, offered } = registered({ status: "none" });

    await vi.waitFor(() => expect(api.project.keptCopy).toHaveBeenCalledWith("opening-1"));
    expect(offered()).toBeUndefined();
  });

  it("is in the File menu, without a toast, for a site opened with one already", async () => {
    const { offered } = registered(KEPT);

    await vi.waitFor(() =>
      expect(offered()).toMatchObject({
        label: "Save the Copy from Before the Update…",
        menu: "file",
      }),
    );
    expect(toast).not.toHaveBeenCalled();
  });

  it("is offered in a toast once a copy is kept, which saves it", async () => {
    const { api, copyKept, offered } = registered(KEPT, {
      status: "saved",
      fileName: "Bakery (for Webforge 0.1.0 to 0.3.1).wforge",
    });
    await vi.waitFor(() => expect(offered()).toBeDefined());

    copyKept();
    await vi.waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        "Webforge kept a copy of this site as it was, for Webforge 0.1.0 to 0.3.1.",
        expect.objectContaining({ action: expect.objectContaining({ label: "Save…" }) }),
      ),
    );
    const [, options] = toast.mock.calls[0] as [string, { action: { onClick: () => void } }];
    options.action.onClick();
    await vi.waitFor(() => expect(api.project.saveKeptCopy).toHaveBeenCalledWith("opening-1"));
    await vi.waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(
        "Saved “Bakery (for Webforge 0.1.0 to 0.3.1).wforge”",
        expect.anything(),
      ),
    );
  });

  it("names the one release a copy opens in, or none when no release does", async () => {
    const one = registered({ ...KEPT, first: "0.3.1", last: "0.3.1" });
    await vi.waitFor(() => expect(one.offered()).toBeDefined());
    one.copyKept();
    await vi.waitFor(() =>
      expect(toast).toHaveBeenLastCalledWith(
        "Webforge kept a copy of this site as it was, for Webforge 0.3.1.",
        expect.anything(),
      ),
    );

    const unnamed = registered({ ...KEPT, first: null, last: null });
    await vi.waitFor(() => expect(unnamed.offered()).toBeDefined());
    unnamed.copyKept();
    await vi.waitFor(() =>
      expect(toast).toHaveBeenLastCalledWith(
        "Webforge kept a copy of this site as it was before the update.",
        expect.anything(),
      ),
    );
  });

  it("says so when the person chose the open site's own file", async () => {
    const { commands, offered } = registered(KEPT, { status: "failed", reason: "open-site" });
    await vi.waitFor(() => expect(offered()).toBeDefined());

    commands.run(COMMAND_IDS.saveKeptCopy);

    await vi.waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "That's this site's own file: save the copy under another name.",
      ),
    );
  });

  it("says so when the copy can't be saved, logs it, and can save again (#2077)", async () => {
    const failures = vi.fn(async () => null);
    setFailureLog(failures);
    const { api, commands, offered } = registered(KEPT);
    await vi.waitFor(() => expect(offered()).toBeDefined());
    api.project.saveKeptCopy.mockRejectedValueOnce(new Error("IPC down"));

    await commands.run(COMMAND_IDS.saveKeptCopy);

    await vi.waitFor(() =>
      expect(toast.error).toHaveBeenCalledExactlyOnceWith(
        "The copy couldn't be saved. Try another folder.",
      ),
    );
    setFailureLog(undefined);
    expect(failures).toHaveBeenCalledExactlyOnceWith("site.saveKeptCopy", "Error");
    expect(toast.success).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(offered()?.enabled).not.toBe(false));
  });

  it("only logs it when the copy can't be looked for: nobody is waiting on it (#2077)", async () => {
    const failures = vi.fn(async () => null);
    setFailureLog(failures);
    const { api, copyKept, offered } = registered(KEPT);
    await vi.waitFor(() => expect(offered()).toBeDefined());
    api.project.keptCopy.mockRejectedValueOnce(new Error("IPC down"));

    copyKept();

    await vi.waitFor(() =>
      expect(failures).toHaveBeenCalledExactlyOnceWith("site.keptCopy", "Error"),
    );
    setFailureLog(undefined);
    expect(toast).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("leaves the File menu when the area is removed", async () => {
    const { dispose, offered } = registered(KEPT);
    await vi.waitFor(() => expect(offered()).toBeDefined());

    dispose?.();

    expect(offered()).toBeUndefined();
  });
});
