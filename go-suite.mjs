// Runs go-programs/ in a browser with Go's own tools and compares each with the same program built by normal Go.
//
//   ./build-go.sh && node go-suite.mjs [safari|chrome|firefox] [fresh]
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { chromium, firefox, webkit } from "@playwright/test";

import { listen, server } from "./server.mjs";
import { openBrowser, safariMemory } from "./webdriver.mjs";

const [which = "chrome", workers = "one"] = process.argv.slice(2);
const here = path.join(import.meta.dirname, "go-programs");
const work = path.resolve(process.env.PROBE_WORK ?? "work");
const bin = path.join(work, "go-native", "bin");
fs.mkdirSync(bin, { recursive: true });

const programs = fs
  .readdirSync(here)
  .filter((f) => f.endsWith(".go"))
  .sort()
  .map((file) => {
    const name = path.basename(file, ".go");
    const input = path.join(here, `${name}.in`);
    return {
      name,
      source: fs.readFileSync(path.join(here, file), "utf8"),
      input: fs.existsSync(input) ? fs.readFileSync(input, "utf8") : "",
    };
  });

const native = new Map(
  programs.map(({ name, input }) => {
    const exe = path.join(bin, name);
    const built = spawnSync("go", ["build", "-o", exe, path.join(here, `${name}.go`)], { encoding: "utf8" });
    if (built.status !== 0) return [name, { code: "build", stdout: "", stderr: built.stderr }];
    const ran = spawnSync(exe, { input, encoding: "utf8", timeout: 20_000 });
    return [name, { code: ran.status, stdout: ran.stdout, stderr: ran.stderr }];
  }),
);

/** What a reader goes by in an error: the messages and the program's own lines, without folders or addresses. */
const errors = (text, name) =>
  text
    .split("\n")
    .filter((l) => l && !l.startsWith("#"))
    .map((l) => l.trim().replace(new RegExp(`\\S*?(?:${name}|main)\\.go:`), "FILE:"))
    .map((l) => l.replace(/ \+0x[0-9a-f]+$/, ""))
    // A deadlock is found by our page, which has no stack to show.
    .filter((l) => name !== "deadlock" || !l.startsWith("FILE:"))
    .filter((l) => l.startsWith("FILE:") || /^(panic|fatal error|usage)/.test(l));

// The first program again five times, for what a run costs once everything is loaded.
const again = Array.from({ length: 5 }, (_, i) => ({ ...programs[0], name: `again-${String(i + 1)}` }));
fs.writeFileSync(path.join(work, "go-programs.json"), JSON.stringify([...programs, ...again]));

const base = await listen();
let browser;
let version;
let messages = [];
let timedOut = false;
const url = `${base}/app?t=go-suite.js&x=${workers}`;
if (["chrome", "firefox", "webkit"].includes(which)) {
  browser =
    which === "chrome"
      ? await chromium.launch({ channel: "chrome" })
      : await { firefox, webkit }[which].launch();
  version = `${which} ${browser.version()}`;
  const page = await browser.newPage();
  page.on("console", (m) => console.log(`[console] ${m.text().slice(0, 400)}`));
  await page.goto(url);
  await page
    .waitForFunction(() => window.msgs.some((m) => m.done), null, { timeout: 300_000, polling: 200 })
    .catch(() => (timedOut = true));
  messages = await page.evaluate(() => window.msgs);
} else {
  browser = await openBrowser(which);
  version = browser.version;
  await browser.goto(url);
  const end = Date.now() + 300_000;
  while (!(await browser.run("return window.msgs.some((m) => m.done)"))) {
    if (Date.now() > end) {
      timedOut = true;
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  messages = await browser.run("return window.msgs");
  console.log(`largest page process after the last run: ${JSON.stringify(safariMemory())} MB`);
}
console.log(
  `${version}, Workers: ${workers}, ${execFileSync("go", ["version"], { encoding: "utf8" }).trim()}, ${String(os.cpus().length)} CPUs, load ${os.loadavg()[0].toFixed(1)}`,
);

let wrong = timedOut ? 1 : 0;
if (timedOut) console.log("TIMED OUT");
const ms = (n) => (n === undefined ? "-" : String(Math.round(n)));
for (const m of messages) {
  if (m.failed !== undefined) {
    wrong++;
    console.log(`FAILED ${m.failed}`);
  }
  if (m.loaded) console.log(`tools and packages loaded in ${ms(m.loaded)} ms`);
  if (!m.name) continue;
  const want = native.get(m.name) ?? native.get(programs[0].name);
  const differs = [
    m.code !== want.code && `exit ${String(m.code)}, not ${String(want.code)}`,
    m.stdout !== want.stdout && `stdout:\n${m.stdout}\n--- not ---\n${want.stdout}`,
    ...[[errors(m.stderr, m.name), errors(want.stderr, m.name)]].map(
      ([a, b]) => a.join("\n") !== b.join("\n") && `errors:\n${m.stderr}\n--- not ---\n${want.stderr}`,
    ),
  ].filter(Boolean);
  if (differs.length > 0) wrong++;
  console.log(
    `${differs.length > 0 ? "DIFFERS" : "same   "} ${m.name.padEnd(20)} total ${ms(m.total).padStart(5)}  compile ${ms(m.compile).padStart(5)}  link ${ms(m.link).padStart(5)}  run ${ms(m.ms).padStart(5)} ms`,
  );
  for (const d of differs) console.log(d);
}
if (which === "chrome" && process.platform === "linux") {
  const { processInfo } = await (await browser.newBrowserCDPSession()).send("SystemInfo.getProcessInfo");
  const sizes = processInfo
    .filter((p) => p.type === "renderer")
    .map((p) =>
      Number(/VmHWM:\s+(\d+)/.exec(fs.readFileSync(`/proc/${String(p.id)}/status`, "utf8"))?.[1] ?? 0),
    );
  console.log(`largest tab at its peak: ${String(Math.round(Math.max(...sizes) / 1024))} MB`);
}
const ran = messages.filter((m) => m.name).length;
console.log(`${String(ran)} of ${String(programs.length + again.length)} ran, ${String(wrong)} wrong`);
await browser.close();
server.close();
process.exitCode = wrong > 0 || ran < programs.length + again.length ? 1 : 0;
