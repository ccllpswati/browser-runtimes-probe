// A one-column comparison written on the library's `Chunk`, to run beside `unifiedMergeView`: comments go between
// removed lines, and removed lines are drawn again only when they change.
import { Chunk } from "@codemirror/merge";
import { Facet, RangeSetBuilder, StateField, Text } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, WidgetType } from "@codemirror/view";

const original = Facet.define({ combine: (v) => v[0] ?? Text.empty });
const limits = Facet.define({ combine: (v) => v[0] ?? { scanLimit: 500, timeout: 50 } });
/** Comments on lines of the old text: the number of each line and the widget to draw. */
export const commented = Facet.define({ combine: (v) => v[0] ?? [] });

export const ownChunks = StateField.define({
  create: (state) => Chunk.build(state.facet(original), state.doc, state.facet(limits)),
  update: (chunks, tr) =>
    tr.docChanged
      ? Chunk.updateB(chunks, tr.state.facet(original), tr.newDoc, tr.changes, tr.state.facet(limits))
      : chunks,
});
export const beforeText = (state) => state.facet(original);

class Removed extends WidgetType {
  constructor(lines, first, words) {
    super();
    Object.assign(this, { lines, first, words, key: JSON.stringify([lines, first, words]) });
  }
  eq(other) {
    return this.key === other.key;
  }
  get estimatedHeight() {
    return this.lines.length * 22;
  }
  toDOM() {
    const dom = document.createElement("div");
    dom.className = "removed";
    this.lines.forEach((line, i) => {
      const row = dom.appendChild(document.createElement("div"));
      row.dataset.before = String(this.first + i);
      const del = row.appendChild(document.createElement("del"));
      let pos = 0;
      for (const [from, to] of this.words[i]) {
        del.append(line.slice(pos, from));
        const word = del.appendChild(document.createElement("span"));
        word.className = "word";
        word.textContent = line.slice(from, to);
        pos = to;
      }
      del.append(line.slice(pos) || (line ? "" : "\u200b"));
    });
    return dom;
  }
}

/** The removed lines of a chunk, in pieces that end at each commented line. */
function removed(builder, chunk, before, notes) {
  if (chunk.fromA === chunk.toA) return;
  const first = before.lineAt(chunk.fromA).number;
  const last = before.lineAt(chunk.endA).number;
  const piece = { lines: [], first, words: [] };
  let side = -1000;
  for (let n = first; n <= last; n++) {
    const line = before.line(n);
    piece.lines.push(line.text);
    piece.words.push(
      chunk.changes
        .map((c) => [
          Math.max(0, chunk.fromA + c.fromA - line.from),
          Math.min(line.length, chunk.fromA + c.toA - line.from),
        ])
        .filter(([from, to]) => from < to),
    );
    const here = notes.filter((c) => c.line === n);
    if (here.length === 0 && n < last) continue;
    builder.add(
      chunk.fromB,
      chunk.fromB,
      Decoration.widget({
        widget: new Removed(piece.lines, piece.first, piece.words),
        block: true,
        side: side++,
      }),
    );
    for (const c of here)
      builder.add(
        chunk.fromB,
        chunk.fromB,
        Decoration.widget({ widget: c.widget, block: true, side: side++ }),
      );
    Object.assign(piece, { lines: [], first: n + 1, words: [] });
  }
}
const removedLines = StateField.define({
  create: (state) => drawRemoved(state),
  update: (deco, tr) =>
    tr.startState.field(ownChunks, false) !== tr.state.field(ownChunks) ||
    tr.startState.facet(commented) !== tr.state.facet(commented)
      ? drawRemoved(tr.state)
      : deco,
  provide: (f) => EditorView.decorations.from(f),
});
function drawRemoved(state) {
  const builder = new RangeSetBuilder();
  const notes = state.facet(commented);
  for (const chunk of state.field(ownChunks)) removed(builder, chunk, state.facet(original), notes);
  return builder.finish();
}

const line = Decoration.line({ class: "cm-addedLine" });
const word = Decoration.mark({ class: "cm-addedWord" });
const added = ViewPlugin.fromClass(
  class {
    constructor(view) {
      this.decorations = this.draw(view);
    }
    update(u) {
      if (u.docChanged || u.viewportChanged) this.decorations = this.draw(u.view);
    }
    draw({ state, viewport }) {
      const builder = new RangeSetBuilder();
      for (const chunk of state.field(ownChunks)) {
        if (chunk.fromB >= viewport.to) break;
        if (chunk.toB <= viewport.from || chunk.fromB === chunk.toB) continue;
        for (let pos = chunk.fromB; pos <= chunk.endB;) {
          const at = state.doc.lineAt(pos);
          builder.add(at.from, at.from, line);
          for (const c of chunk.changes) {
            const from = Math.max(at.from, chunk.fromB + c.fromB);
            const to = Math.min(at.to, chunk.fromB + c.toB);
            if (from < to) builder.add(from, to, word);
          }
          pos = at.to + 1;
        }
      }
      return builder.finish();
    }
  },
  { decorations: (p) => p.decorations },
);

export const ownUnified = ({ before, diffConfig }) => [
  original.of(Text.of(before.split("\n"))),
  diffConfig ? limits.of(diffConfig) : [],
  ownChunks,
  removedLines,
  added,
];
