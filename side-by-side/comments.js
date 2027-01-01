// Comments on lines: kept in a second shared document, and drawn as blocks under their lines, each with a box to
// write in for whoever made it.
import { getChunks, getOriginalDoc } from "@codemirror/merge";
import { StateEffect, StateField } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, WidgetType } from "@codemirror/view";
import * as Y from "yjs";

import { anchor, resolve } from "./anchors.js";
import { beforeText, commented, ownChunks } from "./compare.js";

const setThreads = StateEffect.define();

/** Draws the comments, and keeps the element of each, so one that CodeMirror draws again is the same element. */
export class Threads {
  constructor(notes, me) {
    this.map = notes.getMap("threads");
    Object.assign(this, { me, drawn: new Map(), heights: new Map() });
  }

  /** On `from` to `to` of the live text, or on the line `before` of the old version. */
  add({ content, from, to, before }, said) {
    this.map.doc.transact(() => {
      const thread = new Y.Map();
      this.map.set(crypto.randomUUID(), thread);
      if (before) thread.set("before", before);
      else thread.set("at", anchor(content, from, to));
      thread.set("by", this.me);
      thread.set("text", new Y.Text(said));
    });
  }

  dom(id, view) {
    const known = this.drawn.get(id);
    if (known) {
      known.view = view;
      return known.outer;
    }
    const thread = this.map.get(id);
    const text = thread.get("text");
    // Space around a block is padding, never a margin: CodeMirror doesn't count margins.
    const outer = document.createElement("div");
    outer.className = "around";
    const root = outer.appendChild(document.createElement("section"));
    root.className = "thread";
    const where = root.appendChild(document.createElement("p"));
    const mine = thread.get("by") === this.me;
    const box = root.appendChild(document.createElement(mine ? "textarea" : "div"));
    const drawn = { outer, where, view };
    const resized = () => drawn.view.requestMeasure();
    if (mine) {
      box.rows = 1;
      box.value = text.toString();
      box.addEventListener("input", () =>
        text.doc.transact(() => {
          text.delete(0, text.length);
          text.insert(0, box.value);
        }),
      );
      requestAnimationFrame(() => {
        box.style.height = "auto";
        box.style.height = `${String(box.scrollHeight + 2)}px`;
        resized();
      });
    } else {
      const show = () => {
        box.textContent = text.toString();
        resized();
      };
      text.observe(show);
      show();
    }
    new ResizeObserver(() => {
      if (!root.isConnected) return;
      this.heights.set(id, outer.offsetHeight);
      resized();
    }).observe(root);
    this.drawn.set(id, drawn);
    return outer;
  }
}

class ThreadWidget extends WidgetType {
  constructor(threads, id) {
    super();
    Object.assign(this, { threads, id });
  }
  eq(other) {
    return this.id === other.id;
  }
  get estimatedHeight() {
    return this.threads.heights.get(this.id) ?? 70;
  }
  toDOM(view) {
    return this.threads.dom(this.id, view);
  }
  ignoreEvent() {
    return true;
  }
}

/** Where a line of the old version is in the live text, in one column. */
function placeOf(state, line) {
  const library = getChunks(state);
  const chunks = library?.chunks ?? state.field(ownChunks, false);
  if (!chunks) return null;
  const pos = (library ? getOriginalDoc(state) : beforeText(state)).line(line).from;
  let shift = 0;
  for (const c of chunks) {
    if (c.fromA > pos) break;
    if (pos < c.toA) return { pos: c.fromB, removed: true, own: !library };
    shift = c.toB - c.toA;
  }
  return { pos: state.doc.lineAt(Math.min(pos + shift, state.doc.length)).to, removed: false };
}

/**
 * CodeMirror takes blocks only from its state, and the state changes before the shared text does. So the field moves the
 * comments along with each change, and the plugin corrects them from Yjs just after. `side` is "before" in the editor
 * of the old version; `beside` says that there is one.
 */
export function commentsOn(content, threads, { side = "after", beside = false } = {}) {
  const read = () => {
    const list = [];
    threads.map.forEach((thread, id) => {
      const before = thread.get("before");
      if (before) return void list.push({ id, before });
      if (side === "before") return;
      const place = resolve(content, thread.get("at"));
      if (place) list.push({ id, ...place });
    });
    return list;
  };

  const field = StateField.define({
    create: read,
    update(list, tr) {
      for (const e of tr.effects) if (e.is(setThreads)) return e.value;
      if (!tr.docChanged) return list;
      return list.map((t) => {
        if (t.before) return t;
        const from = tr.changes.mapPos(t.from, 1);
        return { ...t, from, to: Math.max(from, tr.changes.mapPos(t.to, -1)) };
      });
    },
  });
  const draw = (state) => {
    const out = [];
    for (const t of state.field(field)) {
      const block = (side) =>
        Decoration.widget({ widget: new ThreadWidget(threads, t.id), block: true, side });
      if (!t.before) {
        out.push(block(1).range(state.doc.lineAt(Math.min(t.to, state.doc.length)).to));
      } else if (side === "before") {
        out.push(block(1).range(state.doc.line(t.before).to));
      } else if (!beside) {
        const place = placeOf(state, t.before);
        // The library draws removed lines above the line that follows them, at -1; 0 comes between the two. Our own
        // column puts comments between removed lines itself.
        if (place && !place.own) out.push(block(place.removed ? 0 : 1).range(place.pos));
      }
    }
    return Decoration.set(out, true);
  };
  const chunks = (state) => getChunks(state)?.chunks ?? state.field(ownChunks, false);
  const blocks = StateField.define({
    create: draw,
    update: (deco, tr) =>
      tr.docChanged ||
      tr.startState.field(field) !== tr.state.field(field) ||
      chunks(tr.startState) !== chunks(tr.state)
        ? draw(tr.state)
        : deco,
    provide: (f) => EditorView.decorations.from(f),
  });

  const label = ({ state }) => {
    const line = (pos) => state.doc.lineAt(Math.min(pos, state.doc.length)).number;
    for (const t of state.field(field)) {
      const where = threads.drawn.get(t.id)?.where;
      const text = t.before
        ? `On line ${String(t.before)} of the old version`
        : t.gone
          ? "The lines this was about were deleted"
          : `On lines ${String(line(t.from))} to ${String(line(t.to))}`;
      if (where && where.textContent !== text) where.textContent = text;
    }
  };
  const sync = ViewPlugin.fromClass(
    class {
      constructor(view) {
        // Writing in a comment moves nothing; only a new one is read again.
        this.changed = (events) => events.some((e) => e.target === threads.map) && this.later(view);
        threads.map.observeDeep(this.changed);
        queueMicrotask(() => label(view));
      }
      later(view) {
        if (this.waiting) return;
        this.waiting = true;
        queueMicrotask(() => {
          this.waiting = false;
          if (!this.gone) view.dispatch({ effects: setThreads.of(read()) });
        });
      }
      update(u) {
        if (u.docChanged && side === "after") {
          const drawn = u.state.field(field);
          const now = read();
          const same = (t, i) =>
            t.before || (t.from === drawn[i].from && t.to === drawn[i].to && t.gone === drawn[i].gone);
          if (now.length !== drawn.length || !now.every(same)) this.later(u.view);
        }
        if (
          u.docChanged ||
          u.viewportChanged ||
          u.transactions.some((tr) => tr.effects.some((e) => e.is(setThreads)))
        )
          queueMicrotask(() => label(u.view));
      }
      destroy() {
        this.gone = true;
        threads.map.unobserveDeep(this.changed);
      }
    },
  );

  const forOwn = commented.compute([field], (state) =>
    state
      .field(field)
      .filter((t) => t.before)
      .map((t) => ({ line: t.before, widget: new ThreadWidget(threads, t.id) })),
  );
  return [field, blocks, side === "after" ? forOwn : [], sync];
}
