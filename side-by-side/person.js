// One person's editor, with the comparison, the comments and what the other one does. page.js drives it.
import { closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";
import { defaultKeymap, indentWithTab } from "@codemirror/commands";
import { javascript } from "@codemirror/lang-javascript";
import { bracketMatching, foldGutter, foldKeymap, indentOnInput, indentUnit } from "@codemirror/language";
import { getChunks, MergeView, unifiedMergeView } from "@codemirror/merge";
import { highlightSelectionMatches, searchKeymap } from "@codemirror/search";
import { EditorState } from "@codemirror/state";
import {
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
} from "@codemirror/view";
import { yCollab, yUndoManagerKeymap } from "y-codemirror.next";
import { applyAwarenessUpdate, Awareness, encodeAwarenessUpdate } from "y-protocols/awareness";
import * as Y from "yjs";

import { commentsOn, Threads } from "./comments.js";
import { ownChunks, ownUnified } from "./compare.js";
import { lineDiff } from "./linediff.js";
import { mark, plainTheme, sharedMarks } from "./marks.js";
import { after, before } from "./sample.js";
import { typing } from "./typing.js";

const name = new URLSearchParams(location.search).get("name");
const code = new Y.Doc();
const notes = new Y.Doc();
const text = code.getText("text");
const marks = notes.getMap("marks");
const awareness = new Awareness(code);
const color = name === "first" ? "#2456b8" : "#a14d00";
awareness.setLocalState({ user: { name, color, colorLight: `${color}33` } });
const undoManager = new Y.UndoManager(text);

const socket = new WebSocket(`ws://${location.host}/${location.search}`);
socket.binaryType = "arraybuffer";
const send = (kind, update) => {
  const out = new Uint8Array(update.length + 1);
  out[0] = kind;
  out.set(update, 1);
  if (socket.readyState === 1) socket.send(out);
};
let arrived = 0;
const ready = new Promise((resolve) => {
  socket.onmessage = ({ data }) => {
    const m = new Uint8Array(data);
    if (m[0] === 2) return applyAwarenessUpdate(awareness, m.subarray(1), "far");
    Y.applyUpdate(m[0] === 0 ? code : notes, m.subarray(1), "far");
    if (++arrived === 2) resolve();
  };
});
code.on("update", (u, origin) => origin !== "far" && send(0, u));
notes.on("update", (u, origin) => origin !== "far" && send(1, u));
awareness.on("update", ({ added, updated, removed }, origin) => {
  if (origin !== "far") send(2, encodeAwarenessUpdate(awareness, [...added, ...updated, ...removed]));
});

const threads = new Threads(notes, name);
const counts = { edits: 0, untrue: 0, focused: false };
let old = "";
let view = null;
let merge = null;

const common = [
  lineNumbers(),
  highlightActiveLineGutter(),
  highlightSpecialChars(),
  foldGutter(),
  drawSelection(),
  EditorState.allowMultipleSelections.of(true),
  indentOnInput(),
  bracketMatching(),
  highlightActiveLine(),
  highlightSelectionMatches(),
  indentUnit.of("    "),
  EditorState.tabSize.of(4),
  plainTheme,
  javascript(),
];

/** which: off | own | unified | side */
function open({ view: which, lines, linesFirst }) {
  old = before(lines);
  const diffConfig = linesFirst ? { override: lineDiff() } : undefined;
  const live = [
    closeBrackets(),
    keymap.of([
      ...closeBracketsKeymap,
      ...yUndoManagerKeymap,
      ...defaultKeymap,
      ...searchKeymap,
      ...foldKeymap,
      indentWithTab,
    ]),
    common,
    yCollab(text, awareness, { undoManager }),
    sharedMarks(text, marks),
    commentsOn(text, threads, { beside: which === "side" }),
    which === "unified"
      ? unifiedMergeView({
          original: old,
          mergeControls: false,
          allowInlineDiffs: false,
          ...(diffConfig ? { diffConfig } : {}),
        })
      : [],
    which === "own" ? ownUnified({ before: old, diffConfig }) : [],
    EditorView.updateListener.of((u) => {
      if (u.transactions.some((tr) => tr.isUserEvent("input") || tr.isUserEvent("delete"))) counts.edits++;
    }),
  ];
  const parent = document.getElementById("editor");
  const doc = text.toString();
  if (which !== "side") {
    view = new EditorView({ parent, doc, extensions: live });
    return;
  }
  merge = new MergeView({
    a: {
      doc: old,
      extensions: [EditorState.readOnly.of(true), common, commentsOn(text, threads, { side: "before" })],
    },
    b: { doc, extensions: live },
    parent,
    ...(diffConfig ? { diffConfig } : {}),
  });
  view = merge.b;
}

const chunks = () => getChunks(view.state)?.chunks ?? view.state.field(ownChunks, false);

/** Outside the changed stretches, both versions must be the same. */
function holds() {
  if (!chunks()) return true;
  const is = `${view.state.doc.toString()}\n`;
  const was = `${old}\n`;
  let [a, b] = [0, 0];
  for (const c of [...chunks(), { fromA: was.length, fromB: is.length }]) {
    if (was.slice(a, c.fromA) !== is.slice(b, c.fromB)) return false;
    [a, b] = [c.toA, c.toB];
  }
  return true;
}

/** Both versions as the page shows them: unchanged and removed lines, and unchanged and added ones. */
function shown() {
  const read = (line) => {
    const copy = line.cloneNode(true);
    copy.querySelectorAll(".cm-ySelectionCaret").forEach((e) => e.remove());
    return copy.textContent.replaceAll(/[\u200b\u2060]/g, "");
  };
  const lines = (v) => [...v.contentDOM.querySelectorAll(":scope > .cm-line")].map(read).join("\n");
  if (merge) return { was: lines(merge.a), is: lines(merge.b) };
  if (!chunks()) return { was: old, is: lines(view) };
  const was = [];
  const is = [];
  for (const e of view.contentDOM.querySelectorAll(".cm-line, .cm-deletedLine, .removed [data-before]")) {
    if (e.tagName === "DEL" || e.closest(".thread")) continue;
    const gone = !e.classList.contains("cm-line");
    if (!gone) is.push(read(e));
    if (gone || !/cm-(changed|added)Line/.test(e.className)) was.push(read(e));
  }
  return { was: was.join("\n"), is: is.join("\n") };
}

window.person = {
  ready,
  open,
  length: () => text.length,
  text: () => text.toString(),
  height: () => (merge ? merge.dom.scrollHeight : view.contentHeight),
  fill: (lines) => text.insert(0, after(lines, 25)),
  /** A comment on two lines and another on a line of the old version, and a marked stretch. */
  remark() {
    const { doc } = view.state;
    threads.add({ content: text, from: doc.line(10).from, to: doc.line(12).to }, "a");
    threads.add({ before: 31 }, "b");
    mark(text, marks, 300, 420);
  },
  focus() {
    window.focus();
    view.dispatch({ selection: { anchor: 300, head: 420 } });
    view.focus();
  },
  async type({ how, seconds, ...options }) {
    if (how === "none") return new Promise((resolve) => setTimeout(resolve, seconds * 1000));
    const check = () => {
      if (!holds()) counts.untrue++;
    };
    await typing({ view, old, seconds, how, after: check, ...options });
  },
  counts: () => ({ ...counts, focused: view?.hasFocus ?? false }),
  end() {
    const now = shown();
    const live = text.toString();
    return {
      text: live,
      holds: {
        editor: view.state.doc.toString() === live,
        stretches: holds(),
        old: now.was === old,
        live: now.is === live,
      },
    };
  },
};
