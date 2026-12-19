// Two people working in one machine for a while: a shell they share and one of the guest's own, with regular saves and the host's page reloading partway, without a last save.
//   node linux-soak.mjs <snapshot> <alpine|debian> <memory MB> [chrome|firefox] [minutes] [shell command]
import os from "node:os";

import { lab } from "./linux-lab.mjs";

const [from, distro, memory, which = "chrome", length = "45", shell = "exec sh"] = process.argv.slice(2);
const minutes = Number(length);
const SAVE_EVERY = Math.min(3, minutes / 4) * 60_000;
const ONE_WAY = 60; // ms between the two people

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const began = Date.now();
const at = () => `${((Date.now() - began) / 60_000).toFixed(1)} min`;
const commands = [
  "ls -la /etc/nginx",
  "nginx -t",
  "ps ax | grep nginx",
  "curl -si localhost | head -5",
  "tail -n 20 /var/log/nginx/error.log",
  "ss -ltnp",
  "df -h; du -sh /var/log",
  "seq 4000",
  "dd if=/dev/zero of=/tmp/big bs=1M count=20 2>&1; ls -la /tmp; rm /tmp/big",
  "find / -xdev -name '*.conf' | xargs grep -l listen 2>/dev/null",
  "seq 20000 | sort -r | tail -3",
  "strace -c ls / 2>&1 | head -12",
  "chmod 644 /var/www/html/index* && curl -s localhost | head -3; chmod 000 /var/www/html/index*",
  "for i in 1 2 3 4 5; do curl -s -o /dev/null -w '%{http_code} ' localhost; done",
  { open: "vi /tmp/notes-", keys: ["iLooked at the log.\r", "\x1b", ":wq\r"] },
];

const l = await lab(which);
const m = await l.machine();
const screens = { shared: { host: "", guest: "" }, own: { guest: "" } };
const listeners = new Set();
m.listen((e) => {
  if (e.log && /panic|BUG|Oops|trap/i.test(e.log)) console.log(at(), "kernel:", e.log.slice(0, 400));
  if (!e.terminal) return;
  const text = e.text ?? "";
  if (e.terminal === "shared") screens.shared.host += text;
  setTimeout(() => {
    screens[e.terminal].guest += text;
    for (const listener of listeners) listener();
  }, ONE_WAY);
});
const shows = (terminal, text, from) =>
  new Promise((resolve, reject) => {
    const look = () => {
      if (!screens[terminal].guest.slice(from).includes(text)) return;
      clearTimeout(timer);
      listeners.delete(look);
      resolve();
    };
    const timer = setTimeout(() => {
      listeners.delete(look);
      reject(
        new Error(`${terminal}: no ${text} after 90 s; it shows ${screens[terminal].guest.slice(-300)}`),
      );
    }, 90_000);
    listeners.add(look);
    look();
  });

const failures = [];
const answers = [];
const done = { shared: [], own: [] };
let stop = false;
let hold = Promise.resolve();
const busy = new Set();

/** One person's commands in one shell; in the shared one the two take turns. */
async function person(terminal, offset) {
  for (let n = 0; !stop; n++) {
    await hold;
    const doing = (async () => {
      const guest = terminal === "own" || n % 2 === 1;
      const type = async (text) => {
        if (guest) await wait(ONE_WAY);
        await m.call("type", { name: terminal, text });
      };
      const command = commands[(n + offset) % commands.length];
      const t = Date.now();
      const before = screens[terminal].guest.length;
      if (typeof command === "string") await type(`${command}\n`);
      else {
        // A file each: vi rightly stops to ask when the other person has changed it.
        await type(`${command.open}${terminal}\n`);
        for (const keys of command.keys) {
          await wait(400);
          await type(keys);
        }
      }
      // Quoted apart, so that the echo of the typing doesn't count as the answer.
      await type(`echo ${String(n)} > /root/last-${terminal}; echo d""one-${String(n)}.\n`);
      await shows(terminal, `done-${String(n)}.`, before);
      answers.push(Date.now() - t);
      done[terminal][n] = t;
    })();
    busy.add(doing);
    try {
      await doing;
    } catch (e) {
      failures.push(`${at()} ${String(e).slice(0, 600)}`);
      console.log(failures.at(-1));
      stop = true;
    }
    busy.delete(doing);
    await wait(1_000 + Math.random() * 2_000);
  }
}

const boot = { distro, memoryMiB: Number(memory) };
const saves = [];
let refusals = 0;
let sessions;
async function save() {
  // Linux refuses while a program waits for something that can't be interrupted, so try again for a while.
  const t = Date.now();
  let s;
  for (let tries = 0; !s; tries++) {
    try {
      s = await m.call("save", { name: "auto" });
      if (tries > 0) console.log(`${at()} saved after ${tries} refusals, in ${Date.now() - t} ms`);
    } catch (e) {
      const why = /\S+ did not park/.exec(String(e))?.[0];
      if (!why || Date.now() - t > 30_000) throw e;
      refusals++;
      console.log(`${at()} save refused: ${why}`);
      await wait(500);
    }
  }
  sessions = s.ttys;
  saves.push(s);
}
async function reload() {
  let release;
  hold = new Promise((resolve) => (release = resolve));
  await Promise.allSettled([...busy]);
  const t = Date.now();
  await m.restart();
  await m.call("boot", { ...boot, restore: "auto" });
  for (const [i, name] of ["shared", "own"].entries())
    await m.call("attach", { name, session: sessions[i].id });
  const back = Date.now() - t;
  const { out } = await m.call("sh", { command: "cat /root/last-shared /root/last-own" });
  const [shared, own] = out.trim().split("\n").map(Number);
  const lost = Math.max(...[done.shared[shared], done.own[own]].map((kept) => t - kept));
  console.log(`${at()} reloaded: back in ${back} ms, ${Math.round(lost / 1000)} s of work lost`);
  if (lost > 300_000) failures.push(`lost ${lost} ms of work`);
  release();
}

console.log(`${l.version}, ${from}, ${length} min, load ${os.loadavg()[0].toFixed(1)}`);
try {
  await m.call("boot", { ...boot, from });
  for (const name of ["shared", "own"])
    await m.call("open", { name, file: "sh", args: ["-c", shell], user: "root", cols: 100, rows: 30 });
  await save();
  const people = [person("shared", 0), person("own", 7)];
  const end = began + minutes * 60_000;
  let nextSave = Date.now() + SAVE_EVERY;
  const EVERY = minutes > 15 ? 300_000 : 20_000;
  let nextWord = Date.now() + 5_000;
  let reloaded = false;
  while (Date.now() < end && !stop) {
    await wait(1_000);
    if (m.problems.length > 0) throw new Error(m.problems.join("; "));
    if (!reloaded && Date.now() - began > minutes * 0.45 * 60_000) {
      reloaded = true;
      await reload();
    }
    if (Date.now() > nextSave) {
      await save();
      nextSave = Date.now() + SAVE_EVERY;
    }
    if (Date.now() > nextWord) {
      nextWord = Date.now() + EVERY;
      console.log(at(), `${answers.length} commands, tab ${JSON.stringify(await l.memory())}`);
    }
  }
  stop = true;
  await Promise.all(people);
  await wait(500);
  if (screens.shared.host !== screens.shared.guest) failures.push("the two saw different screens");
} catch (e) {
  failures.push(`${at()} ${String(e).slice(0, 600)}`);
} finally {
  const sorted = answers.toSorted((a, b) => a - b);
  const tab = await l.memory().catch(() => null);
  const worst = (key) => Math.round(Math.max(...saves.map((s) => s[key])));
  console.log(
    `${failures.length > 0 ? "FAIL" : "PASS"} ${at()}: ${answers.length} commands, median ${sorted[sorted.length >> 1]} ms, slowest ${sorted.at(-1)} ms; ${saves.length} saves and ${refusals} refusals, pausing at most ${worst("paused")} ms, ${worst("ms")} ms in all, ${(worst("gzip") / 1e6).toFixed(1)} MB; tab ${JSON.stringify(tab)}`,
  );
  for (const f of failures) console.log("  ", f);
  await Promise.race([l.close(), wait(10_000)]);
  process.exit(failures.length > 0 ? 1 : 0);
}
