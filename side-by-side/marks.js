// What else an editor for two people draws: stretches either of them has marked, and a plain theme.
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { StateEffect, StateField } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin } from "@codemirror/view";
import { tags } from "@lezer/highlight";
import * as Y from "yjs";

const moved = StateEffect.define();

const store = (text, index, assoc) =>
  Y.encodeRelativePosition(Y.createRelativePositionFromTypeIndex(text, index, assoc));
const find = (text, stored) =>
  Y.createAbsolutePositionFromRelativePosition(Y.decodeRelativePosition(stored), text.doc)?.index ?? 0;

export const mark = (text, marks, from, to) =>
  marks.set(crypto.randomUUID(), { start: store(text, from, 0), end: store(text, to, -1) });

const draw = (text, marks) =>
  Decoration.set(
    [...marks.values()]
      .map(({ start, end }) => [find(text, start), find(text, end)])
      .filter(([from, to]) => from < to)
      .map(([from, to]) => Decoration.mark({ class: "marked" }).range(from, to)),
    true,
  );

/** The marks move along with each change, and are read again from the shared map when that changes. */
export function sharedMarks(text, marks) {
  const field = StateField.define({
    create: () => draw(text, marks),
    update: (set, tr) => tr.effects.find((e) => e.is(moved))?.value ?? set.map(tr.changes),
    provide: (f) => EditorView.decorations.from(f),
  });
  const watch = ViewPlugin.define((view) => {
    const changed = () => queueMicrotask(() => view.dispatch({ effects: moved.of(draw(text, marks)) }));
    marks.observe(changed);
    return { destroy: () => marks.unobserve(changed) };
  });
  return [field, watch];
}

export const plainTheme = [
  EditorView.theme({
    "&": { height: "100%", fontSize: "13px" },
    ".cm-scroller": { fontFamily: "monospace", lineHeight: "1.6" },
    ".marked": { backgroundColor: "#fff0b3" },
  }),
  syntaxHighlighting(
    HighlightStyle.define([
      { tag: tags.keyword, color: "#7a2ea0" },
      { tag: [tags.string, tags.number], color: "#8a4b00" },
      { tag: tags.comment, color: "#666", fontStyle: "italic" },
      { tag: tags.function(tags.variableName), color: "#1d4fa8" },
      { tag: tags.propertyName, color: "#3b467f" },
    ]),
  ),
];
