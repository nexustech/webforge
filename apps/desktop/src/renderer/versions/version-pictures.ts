import { reportFailure } from "../log.js";

/**
 * How long after the last version saved its picture is asked for (#1561): drawing one starts a
 * build and a window of its own, which would otherwise run beside what comes straight after a
 * version (the change to every page, the restore, an AI app's edit) and slow it on a busy computer.
 */
export const PICTURE_DELAY_MS = 2_000;

/** The versions whose pictures are still to be asked for, and how to stop asking. */
export type VersionPictures<T> = {
  /** Asks for `version`'s picture once no other version has been saved for a moment. */
  add(version: T): void;
  /** Asks for no more. */
  stop(): void;
};

/**
 * Asks `draw` for each version's picture (#1561), oldest first, once {@link PICTURE_DELAY_MS} has
 * passed with no other version saved; each picture after the one before it is done.
 */
export function versionPictures<T>(
  draw: (version: T) => Promise<unknown>,
  delayMs = PICTURE_DELAY_MS,
): VersionPictures<T> {
  const waiting: T[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let drawing = false;
  let stopped = false;
  const drawAll = async () => {
    timer = undefined;
    if (drawing) return;
    drawing = true;
    try {
      for (let version = waiting.shift(); version !== undefined && !stopped; ) {
        // silent: that version is listed without its picture; the rest are still asked for.
        await draw(version).catch((error: unknown) => reportFailure("versions.picture", error));
        version = waiting.shift();
      }
    } finally {
      drawing = false;
    }
  };
  return {
    add(version) {
      if (stopped) return;
      waiting.push(version);
      clearTimeout(timer);
      timer = setTimeout(() => void drawAll(), delayMs);
    },
    stop() {
      stopped = true;
      clearTimeout(timer);
      waiting.length = 0;
    },
  };
}
