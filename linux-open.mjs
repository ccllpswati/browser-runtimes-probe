// How long a saved machine takes from its file having arrived to a command typed in a terminal, several times over.
//   node linux-open.mjs <snapshot> <alpine|debian> <memory MB> [chrome|firefox] [times] [shell command]
import os from "node:os";

import { lab } from "./linux-lab.mjs";

const [from, distro, memory, which = "chrome", times = "3", shell = "exec sh"] = process.argv.slice(2);
const l = await lab(which);
console.log(`${l.version}, ${from}, load ${os.loadavg()[0].toFixed(1)} on ${String(os.cpus().length)} CPUs`);
try {
  for (let i = 0; i < Number(times); i++) {
    const m = await l.machine();
    let screen = "";
    let seen = () => {};
    m.listen((e) => {
      if (!e.terminal) return;
      screen += e.text ?? `[ended ${JSON.stringify(e.ended)}]`;
      seen();
    });
    const shows = (text) =>
      new Promise((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error(`no ${String(text)} in: ${screen.slice(-500)}`)),
          60_000,
        );
        seen = () => {
          if (!text.test(screen)) return;
          clearTimeout(timer);
          resolve();
        };
        seen();
      });
    const boot = await m.call("boot", { distro, memoryMiB: Number(memory), from });
    const t = performance.now();
    await m.call("open", { name: "a", file: "sh", args: ["-c", shell], user: "root" });
    // Written so that only the answer, and not the echo of the typing, has the word.
    await m.call("type", { name: "a", text: 'echo us""able\n' });
    await shows(/usable/);
    const usable = performance.now() - t;
    await m.call("type", { name: "a", text: "curl -s -o /dev/null -w 'code=%{http_code}.\\n' localhost\n" });
    await shows(/code=\d+\./);
    const code = /code=(\d+)\./.exec(screen)?.[1];
    console.log(
      `open ${Math.round(boot.ms)} ms + terminal ${Math.round(usable)} ms = ${Math.round(boot.ms + usable)} ms; nginx says ${code} after ${Math.round(boot.ms + performance.now() - t)} ms; ${Math.round(boot.arrived / 1e5) / 10} MB; tab ${JSON.stringify(await l.memory())}; problems ${JSON.stringify(m.problems)}`,
    );
    await m.close();
  }
} finally {
  await l.close();
}
