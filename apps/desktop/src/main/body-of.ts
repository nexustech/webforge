/**
 * The body of `message`, a request or a response, read as it comes, or `too-large` once it passes
 * `limit` bytes, when it stops reading: however it's sent, chunked or compressed, with no length or
 * a false one.
 */
export async function bodyOf(
  message: Pick<Response, "body">,
  limit: number,
): Promise<Uint8Array<ArrayBuffer> | "too-large"> {
  const reader = message.body?.getReader();
  if (reader === undefined) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel().catch(() => undefined);
      return "too-large";
    }
    chunks.push(value);
  }
  const data = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    data.set(chunk, at);
    at += chunk.byteLength;
  }
  return data;
}
