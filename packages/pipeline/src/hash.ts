import { createHash } from "node:crypto";

/** The SHA-256 of `data`, in lower-case hex: the site build's and the code trust record's (#2637). */
export const sha256 = (data: string | Uint8Array) =>
  createHash("sha256").update(data).digest("hex");
