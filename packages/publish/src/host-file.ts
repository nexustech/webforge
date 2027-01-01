import { PublishError } from "./publisher.js";

/**
 * The most that's read of a file on a host: its manifest and its `.htaccess` are all there is to
 * read, and the manifest of a site of 100,000 files is about 15 MB. A host that never stops sending
 * one would fill the memory (#2850, #2949).
 */
export const MAX_HOST_FILE_BYTES = 32 * 1024 * 1024;

/**
 * Gathers a file as a host sends it, whatever the protocol: `add` throws `too-large` at the piece
 * that takes it past `maxBytes`, whatever size the host said it was.
 */
export function gatherHostFile(maxBytes = MAX_HOST_FILE_BYTES) {
  const pieces: Uint8Array[] = [];
  let size = 0;
  return {
    add(piece: Uint8Array): void {
      size += piece.byteLength;
      if (size > maxBytes) {
        throw new PublishError("too-large", "The host's file is too large to read");
      }
      pieces.push(piece);
    },
    /** The file, once the host has sent it all. */
    whole: () => new Uint8Array(Buffer.concat(pieces)),
  };
}
