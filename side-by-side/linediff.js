// A diff for `diffConfig.override`: lines first, then the characters within each changed stretch.
//
// Each distinct line becomes one character, so the library's own diff compares lines. Without this it compares
// characters over the whole file, and gives the file up as one change when what differs spans more than about 16 kB.
import { Change, diff } from "@codemirror/merge";

/** Lines with their line break, so that joining them gives the text again. */
const split = (text) => text.match(/[^\n]*\n|[^\n]+$/g) ?? [];

/**
 * An added or removed block that begins like the line after it can sit one line further down. The library loses a line
 * when such a block begins with an empty line and stands before one, so blocks go as far down as they can.
 */
function slide(c, a, b, end) {
  const [text, from, to] =
    c.fromA === c.toA ? [b, c.fromB, c.toB] : c.fromB === c.toB ? [a, c.fromA, c.toA] : [];
  if (!text) return c;
  let by = 0;
  while (c.toA + by < end && text[from + by] === text[to + by]) by++;
  return new Change(c.fromA + by, c.toA + by, c.fromB + by, c.toB + by);
}

export function lineDiff({ lines = { scanLimit: 2000, timeout: 50 }, within = { scanLimit: 500 } } = {}) {
  return (a, b) => {
    const ids = new Map();
    const encode = (text) => {
      const starts = [0];
      let out = "";
      for (const line of split(text)) {
        // Past the last usable character, lines are taken as equal only if the refining step finds them so.
        if (!ids.has(line)) ids.set(line, String.fromCharCode(Math.min(0xd7ff, ids.size + 1)));
        out += ids.get(line);
        starts.push(starts.at(-1) + line.length);
      }
      return { out, starts };
    };
    const [x, y] = [encode(a), encode(b)];
    if (ids.size > 0xd7fe) return diff(a, b, within);
    const changes = diff(x.out, y.out, lines);
    return changes.flatMap((found, i) => {
      const c = slide(found, x.out, y.out, changes[i + 1]?.fromA ?? x.out.length);
      const [fromA, toA, fromB, toB] = [
        x.starts[c.fromA],
        x.starts[c.toA],
        y.starts[c.fromB],
        y.starts[c.toB],
      ];
      if (fromA === toA || fromB === toB) return [new Change(fromA, toA, fromB, toB)];
      return diff(a.slice(fromA, toA), b.slice(fromB, toB), within).map(
        (d) => new Change(fromA + d.fromA, fromA + d.toA, fromB + d.fromB, fromB + d.toB),
      );
    });
  };
}
