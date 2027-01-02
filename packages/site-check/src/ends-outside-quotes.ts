/**
 * For each place of `text`, where what's open there ends: the place of the next `close` outside
 * quotes, or -1 where there is none. A quote that never closes leaves everything before it open.
 * Read once from the end back, each place going by the ones after it (#3232): looked for from each
 * `<a` or `[` on, text of nothing else took the square of its length.
 */
export function endsOutsideQuotes(text: string, close: string): Int32Array {
  const ends = new Int32Array(text.length + 1).fill(-1);
  /** The next of each quote. */
  let double = -1;
  let single = -1;
  for (let at = text.length - 1; at >= 0; at--) {
    const character = text.charAt(at);
    let end = ends[at + 1] ?? -1;
    if (character === close) {
      end = at;
    } else if (character === '"') {
      end = double === -1 ? -1 : (ends[double + 1] ?? -1);
      double = at;
    } else if (character === "'") {
      end = single === -1 ? -1 : (ends[single + 1] ?? -1);
      single = at;
    }
    ends[at] = end;
  }
  return ends;
}
