// One person typing fast: small random edits, mostly near one place, as people type, moving on now and then.
const pieces = "abcdefgh ;(){}";
const kinds = [
  (doc, pos, random) => ({ from: pos, insert: pieces[random(pieces.length)] }),
  (doc, pos) => ({ from: pos, insert: "x" }),
  (doc, pos) => ({ from: pos, insert: "\n" }),
  (doc, pos) => ({ from: pos, to: Math.min(doc.length, pos + 1) }),
  (doc, pos, random) => ({ from: pos, to: Math.min(doc.length, pos + 1 + random(120)) }),
  (doc, pos) => ({ from: doc.lineAt(pos).from, to: Math.min(doc.length, doc.lineAt(pos).to + 1) }),
  (doc, pos, random) => ({
    from: doc.lineAt(pos).from,
    insert: `added ${String(random(99))}\nlet sum = 0;\n    }\n`,
  }),
  (doc, pos, random, old) => {
    const from = random(old.length);
    return { from: pos, insert: old.slice(from, from + random(300)) };
  },
];

/**
 * how: `changes` hands each edit to the editor as a transaction. `input` selects the place and has the browser edit the
 * page there, as a key does, which CodeMirror then reads back.
 */
export async function typing({ view, old, seconds, seed, every, how, after }) {
  let state = seed;
  const random = (n) => (state = (state * 48271) % 2147483647) % n;
  let near = random(view.state.doc.length);
  const until = performance.now() + seconds * 1000;
  while (performance.now() < until) {
    const { doc } = view.state;
    if (random(12) === 0) near = random(doc.length + 1);
    const pos = Math.min(doc.length, Math.max(0, near + random(40) - 20));
    const edit = kinds[random(kinds.length)](doc, pos, random, old);
    if (how === "input") {
      view.dispatch({ selection: { anchor: edit.from, head: edit.to ?? edit.from } });
      if (edit.insert === "\n") document.execCommand("insertParagraph");
      else if (edit.insert) document.execCommand("insertText", false, edit.insert);
      else document.execCommand("delete");
    } else view.dispatch({ changes: edit, userEvent: "input" });
    after();
    await new Promise((resolve) => setTimeout(resolve, every));
  }
}
