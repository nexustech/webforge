import { LOADING_DELAY_MS, toast } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WindowContext } from "../editor/areas.js";
import { COMMAND_IDS } from "../shell/command-ids.js";
import { createCommandRegistry } from "../shell/commands.js";
import { registerCloseSiteCommand } from "./close-site.js";
import { connectKeptCopy } from "./kept-copy.js";
import { registerSaveSiteZipCommand } from "./save-site-zip.js";
import { sayWhileSlow } from "./say-while-slow.js";
import { mainForTest } from "./say-while-slow.test-helper.js";

vi.mock("../storage/index.js", () => ({ siteSession: () => "opening-1" }));

const shown = vi.spyOn(toast, "loading").mockReturnValue("notice");
const gone = vi.spyOn(toast, "dismiss").mockReturnValue("notice");

beforeEach(() => {
  vi.useFakeTimers();
  shown.mockClear();
  gone.mockClear();
});
afterEach(() => vi.useRealTimers());

/** Work under way, and main's events. */
function working(options?: { asksFirst: boolean }) {
  const main = mainForTest();
  const work = Promise.withResolvers<string>();
  const done = sayWhileSlow(() => work.promise, "Saving…", main, options);
  return { main, work, done };
}

describe("sayWhileSlow (#3162)", () => {
  it("says nothing of quick work, and what's going on once it's slow, until it's over", async () => {
    const { main, work, done } = working();
    vi.advanceTimersByTime(LOADING_DELAY_MS - 1);
    expect(shown).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(shown).toHaveBeenCalledExactlyOnceWith("Saving…");
    work.resolve("saved");
    expect(await done).toBe("saved");
    expect(gone).toHaveBeenCalledExactlyOnceWith("notice");
    expect(main.listening()).toBe(0);
  });

  it("waits for the file to be chosen in main's Save dialog, however long that takes", () => {
    const { main } = working({ asksFirst: true });
    vi.advanceTimersByTime(60_000);
    expect(shown).not.toHaveBeenCalled();
    main.chosen();
    vi.advanceTimersByTime(LOADING_DELAY_MS);
    expect(shown).toHaveBeenCalledOnce();
  });

  it("goes while main asks about unsaved changes, and comes back once that's answered", () => {
    const { main } = working();
    vi.advanceTimersByTime(LOADING_DELAY_MS);
    main.askingUnsaved();
    expect(gone).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(60_000);
    expect(shown).toHaveBeenCalledOnce();
    main.chosen();
    vi.advanceTimersByTime(LOADING_DELAY_MS);
    expect(shown).toHaveBeenCalledTimes(2);
  });

  it("goes when the work fails, which its caller says", async () => {
    const { main, work, done } = working();
    vi.advanceTimersByTime(LOADING_DELAY_MS);
    work.reject(new Error("full"));
    await expect(done).rejects.toThrow("full");
    expect(gone).toHaveBeenCalledOnce();
    expect(main.listening()).toBe(0);
  });
});

describe("the site commands that can be slow (#3162)", () => {
  const never = () => new Promise<never>(() => undefined);

  it.each([
    [
      COMMAND_IDS.closeSite,
      t("site.close.working"),
      false,
      (commands, main) => registerCloseSiteCommand(commands, never, main, vi.fn()),
    ],
    [
      COMMAND_IDS.saveSiteZip,
      t("site.zip.working"),
      true,
      (commands, main) => registerSaveSiteZipCommand(commands, never, main),
    ],
    [
      COMMAND_IDS.saveKeptCopy,
      t("site.keptCopy.working"),
      true,
      (commands, main) =>
        connectKeptCopy({
          commands,
          api: {
            project: {
              ...main,
              keptCopy: async () => ({ status: "kept", first: null, last: null }),
              saveKeptCopy: never,
            },
            app: { onCopyKept: () => () => undefined },
          },
        } as unknown as WindowContext),
    ],
  ] satisfies [
    string,
    string,
    boolean,
    (
      commands: ReturnType<typeof createCommandRegistry>,
      main: ReturnType<typeof mainForTest>,
    ) => unknown,
  ][])("%s says what's going on once it's slow", async (id, words, asksFirst, register) => {
    const commands = createCommandRegistry();
    const main = mainForTest();
    register(commands, main);
    await vi.advanceTimersByTimeAsync(0);
    void commands.run(id);
    await vi.advanceTimersByTimeAsync(LOADING_DELAY_MS);
    // Main's Save dialog is up until a file is chosen in it.
    expect(shown).toHaveBeenCalledTimes(asksFirst ? 0 : 1);
    if (asksFirst) {
      main.chosen();
      await vi.advanceTimersByTimeAsync(LOADING_DELAY_MS);
    }
    expect(shown).toHaveBeenCalledExactlyOnceWith(words);
  });
});
