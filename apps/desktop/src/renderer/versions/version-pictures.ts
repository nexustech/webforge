/**
 * How long after the last version saved its picture is asked for (#1561): drawing one starts a
 * build and a window of its own, which would otherwise run beside what comes straight after a
 * version (the change to every page, the restore, an AI app's edit) and slow it on a busy computer.
 */
export const PICTURE_DELAY_MS = 2_000;

/** The versions whose pictures are still to be asked for, and how to stop asking. */
export type VersionPictures = {
  /** Asks for version `id`'s picture once no other version has been saved for a moment. */
  add(id: string): void;
  /** Asks for no more. */
  stop(): void;
};

/**
 * Asks `draw` for each version's picture (#1561), oldest first, once {@link PICTURE_DELAY_MS} has
 * passed with no other version saved; each picture after the one before it is done.
 */
export function versionPictures(
  draw: (id: string) => Promise<unknown>,
  delayMs = PICTURE_DELAY_MS,
): VersionPictures {
  const waiting: string[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let drawing = false;
  let stopped = false;
  const drawAll = async () => {
    timer = undefined;
    if (drawing) return;
    drawing = true;
    try {
      for (let id = waiting.shift(); id !== undefined && !stopped; id = waiting.shift()) {
        await draw(id);
      }
    } finally {
      drawing = false;
    }
  };
  return {
    add(id) {
      if (stopped) return;
      waiting.push(id);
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
