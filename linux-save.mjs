// How often a busy machine refuses to be saved, and how soon trying again works: df runs over and over.
//   node linux-save.mjs <snapshot> <alpine|debian> <memory MB> [chrome|firefox] [saves] [shell command] [seconds between]
import { lab } from "./linux-lab.mjs";

const [from, distro, memory, which = "chrome", saves = "25", shell = "exec sh", gap = "0"] =
  process.argv.slice(2);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const l = await lab(which);
const m = await l.machine();
const sh = async (command) => (await m.call("sh", { command })).out.trim();
try {
  await m.call("boot", { distro, memoryMiB: Number(memory), from });
  await m.call("open", { name: "a", file: "sh", args: ["-c", shell], user: "root" });
  await m.call("type", {
    name: "a",
    text: `grep autofs /proc/mounts; time df >/dev/null; while :; do df >/dev/null 2>&1; echo . >>/root/dfs; sleep ${gap}; done\n`,
  });
  let screen = "";
  m.listen((e) => (screen += e.text ?? ""));
  await wait(3_000);
  console.log(screen.slice(0, 900));
  console.log(
    await sh(
      "for i in 1 2 3 4 5 6 7 8; do for p in $(pgrep -x df); do echo \"$(cut -d' ' -f3 /proc/$p/stat) $(cat /proc/$p/wchan 2>/dev/null)\"; done; sleep 0.05; done | sort | uniq -c",
    ),
  );
  let refused = 0;
  let slowest = 0;
  for (let i = 0; i < Number(saves); i++) {
    const t = Date.now();
    for (let tries = 1; ; tries++) {
      try {
        await m.call("save", { name: "auto" });
        if (tries > 1) slowest = Math.max(slowest, Date.now() - t);
        break;
      } catch (e) {
        refused++;
        if (refused < 4) console.log("refused:", String(e).slice(0, 160).replaceAll("\n", " "));
        if (tries === 40) throw e;
        await wait(250);
      }
    }
  }
  const before = Number(await sh("wc -l </root/dfs"));
  await wait(2_000);
  const after = Number(await sh("wc -l </root/dfs"));
  console.log(
    `${saves} saves, ${refused} refusals, at worst ${slowest} ms until one worked; the loop still runs: ${before} then ${after}; problems ${JSON.stringify(m.problems)}`,
  );
} catch (e) {
  console.log("FAILED", String(e).slice(0, 600));
  process.exitCode = 1;
} finally {
  await l.close();
}
