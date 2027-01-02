/**
 * What became of a file to remove (#3197): the host removed it, it was gone already, or the host
 * refused and it's still there, or may be.
 */
export type Removal = "removed" | "gone" | "refused";

/** Whether a file is on the host; `unsure` when the host won't say. */
export type Presence = "yes" | "no" | "unsure";

/**
 * What became of a file sent in place: it's there, or the host refused before it had touched what
 * was there (`refusal` is its answer).
 */
export type Sent = { readonly sent: true } | { readonly sent: false; readonly refusal: unknown };

/**
 * The single steps a publish takes on the files of a host's folder, over one connection, whatever
 * the protocol (FTP, FTPS, SFTP). Paths are relative to the folder and `/`-separated. Each throws
 * when the connection is lost.
 */
export interface RemoteFiles {
  /**
   * The file at `path`, or `undefined` when the host gives none: it isn't there, or the host won't
   * let it be read. {@link isThere} tells the two apart, for whoever would act on a missing one.
   */
  read(path: string): Promise<Uint8Array | undefined>;
  /** Whether there's a file at `path`, asked of one that {@link read} gave nothing for (#3249). */
  isThere(path: string): Promise<Presence>;
  /**
   * Sends `data` to `path` itself, over what's there: stopped half-way, it leaves part of it. Throws
   * for any failure but a refusal known to have come first.
   */
  send(path: string, data: Uint8Array): Promise<Sent>;
  /** Has the file at `from` replace the one at `to`, in one step; `false` when the host refuses. */
  rename(from: string, to: string): Promise<boolean>;
  /** Removes the file at `path`, and says what became of it. */
  remove(path: string): Promise<Removal>;
  /** Whether `error`, from any of these, is the host's own refusal, its connection still there. */
  isRefusal(error: unknown): boolean;
}
