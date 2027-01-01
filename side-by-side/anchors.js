// Where a comment sits, as Yjs relative positions: its first and last character and, for when those are all gone, the
// line breaks around them.
import * as Y from "yjs";

const at = (text, index, assoc) =>
  Y.encodeRelativePosition(Y.createRelativePositionFromTypeIndex(text, index, assoc));
const now = (text, stored) =>
  Y.createAbsolutePositionFromRelativePosition(Y.decodeRelativePosition(stored), text.doc)?.index ?? null;
/** One character, as the positions either side of it, both tied to it: they meet when it is deleted. */
const character = (text, index) => [at(text, index, 0), at(text, index + 1, -1)];
const alive = (text, pair) => {
  const from = now(text, pair[0]);
  return from === null || now(text, pair[1]) === from ? null : from;
};

/** `from` and `to` are the start of the first line and the end of the last. */
export function anchor(text, from, to) {
  const whole = text.toString();
  const entry = { from: at(text, from, 0), to: at(text, to, -1) };
  entry.above = from > 0 ? character(text, from - 1) : null;
  entry.below = to < whole.length ? character(text, to) : null;
  return entry;
}

/** Null while the code it's about hasn't come yet; `gone` when its lines were deleted. */
export function resolve(text, entry) {
  const from = now(text, entry.from);
  const to = now(text, entry.to);
  if (from === null || to === null) return null;
  if (from < to) return { from, to, gone: false };
  const above = entry.above ? alive(text, entry.above) : -1;
  const below = entry.below ? alive(text, entry.below) : text.length;
  if (above !== null && below !== null && above < below) return { from: above + 1, to: below, gone: false };
  return { from, to: from, gone: true };
}
