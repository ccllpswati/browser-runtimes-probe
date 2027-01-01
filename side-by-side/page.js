// Two people side by side in one page, each in a frame with an editor, a copy of the document and a connection of their
// own. A driver calls `start` once, then `look` again and again; neither waits for anything.
const settings = Object.fromEntries(new URLSearchParams(location.search));
const room = crypto.randomUUID();
const errors = [];
const people = [];
let stage = "opening";
let result = null;

/** Safari's stacks leave the message out. */
const tell = (e) => (e?.stack ? `${String(e)}\n${e.stack}` : String(e));
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async (ready) => {
  while (!ready()) await pause(20);
};
async function join(name) {
  const frame = document.createElement("iframe");
  frame.src = `/person?${new URLSearchParams({ room, name, delay: settings.delay ?? 60 })}`;
  document.body.append(frame);
  await until(() => frame.contentWindow.person);
  const { person } = frame.contentWindow;
  frame.contentWindow.addEventListener("error", (e) => errors.push(tell(e.error ?? e.message)));
  frame.contentWindow.addEventListener("unhandledrejection", (e) => errors.push(tell(e.reason)));
  const { error } = frame.contentWindow.console;
  // CodeMirror reports what goes wrong inside an extension there.
  frame.contentWindow.console.error = (...all) => {
    errors.push(all.map(tell).join(" "));
    error(...all);
  };
  people.push(person);
  return person;
}

async function run({ view, seconds, every, how, seed, lines }) {
  const [a, b] = [await join("first"), await join("second")];
  await Promise.all([a.ready, b.ready]);
  a.fill(lines);
  await until(() => b.length() === a.length());
  for (const p of [a, b]) p.open({ view, lines, linesFirst: seed % 2 === 0 });
  if (settings.comments !== "none") a.remark();
  if (settings.cursor !== "none") a.focus();
  await pause(300);
  stage = "typing";
  const kinds = { changes: ["changes", "changes"], input: ["input", "changes"], keys: ["none", "changes"] }[
    how
  ];
  await Promise.all(
    [a, b].map((p, i) => p.type({ seconds, every, how: kinds[i], seed: 17 * seed + i * 1009 + 1 })),
  );
  stage = "settling";
  // On a slow machine what the other one typed is still on its way; what hasn't come after 20 s was lost.
  for (let n = 0; n < 40 && (n < 2 || a.text() !== b.text()); n++) await pause(500);
  // The file has grown, and CodeMirror draws only what fits.
  const height = Math.max(a.height(), b.height()) + 2000;
  for (const frame of document.querySelectorAll("iframe")) frame.style.height = `${String(height)}px`;
  await pause(1000);
  const [x, y] = [a.end(), b.end()];
  result = { sameText: x.text === y.text, first: x.holds, second: y.holds };
  stage = "done";
}

// Tells a frozen page from a driver that is stuck.
setInterval(() => void fetch("/alive").catch(() => {}), 500);
window.start = (options) => {
  run(options).catch((e) => {
    errors.push(tell(e));
    stage = "broken";
  });
  return true;
};
window.look = () => ({
  stage,
  result,
  errors: errors.slice(0, 3),
  faults: errors.length,
  visible: document.visibilityState,
  people: people.map((p) => p.counts()),
});
