// Runs the blocks of a script in a machine, one after another, and can keep the result:
//   node linux-try.mjs <script> <alpine|debian> [memory MB] [snapshot to start from, or -] [snapshot to save] [browser]
// Blocks are separated by lines "#--- <seconds allowed>".
import fs from "node:fs";

import { lab } from "./linux-lab.mjs";

const [script, distro, memory = "512", from = "-", save, which] = process.argv.slice(2);
const l = await lab(which);
const m = await l.machine();
m.listen((e) => e.log && console.log("log", e.log.slice(0, 300)));
let failed = 0;
try {
  const start = from === "-" ? {} : { from };
  console.log(l.version, "boot", await m.call("boot", { distro, memoryMiB: Number(memory), ...start }));
  for (const block of fs
    .readFileSync(script, "utf8")
    .split(/^#--- /m)
    .slice(1)) {
    const [seconds, ...lines] = block.split("\n");
    const command = lines.join("\n").trim();
    try {
      const r = await m.call("sh", { command, timeout: Number(seconds) * 1000 });
      console.log(`$ ${command}\n[${Math.round(r.ms)} ms, exit ${r.code}]\n${r.out.trim().slice(-2500)}\n`);
      if (r.code !== 0) failed++;
    } catch (e) {
      failed++;
      console.log(`$ ${command}\n!! ${String(e).slice(0, 400)}\n`);
    }
  }
  if (save) console.log("saved", save, await m.call("save", { file: save }));
  console.log("memory", await l.memory(), "problems", m.problems, "failed blocks", failed);
} finally {
  await l.close();
}
