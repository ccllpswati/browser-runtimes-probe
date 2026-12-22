// Runs the folders of go-packages/ in a browser, and their tests, and compares each with normal Go.
//
//   ./build-go.sh && ./build-go-std.sh && node go-packages.mjs [chrome|firefox|webkit|safari] [only these jobs]
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { chromium, firefox, webkit } from "@playwright/test";

import { listen, server } from "./server.mjs";
import { openBrowser, safariMemory } from "./webdriver.mjs";

const [which = "chrome", only = ""] = process.argv.slice(2);
const here = path.join(import.meta.dirname, "go-packages");
const work = path.resolve(process.env.PROBE_WORK ?? "work");
const bin = path.join(work, "go-native", "packages");
fs.mkdirSync(bin, { recursive: true });

const jobs = [
  ["main-with-tests", "", "run"],
  ["main-with-tests", "", "test"],
  ["failing", "", "test"],
  ["panics", "", "test"],
  ["several", "", "test"],
  ["several", "cmd/till", "run"],
  ["wrong-name", "", "test"],
  ["deadlock", "", "test"],
  ["http-handler", "", "test"],
  ["two-mains", "", "run"],
  ["outside-package", "", "run"],
]
  .map(([folder, dir, mode]) => ({
    name: `${mode} ${path.join(folder, dir)}`,
    ...{ folder, dir, mode },
    sources: Object.fromEntries(
      fs
        .readdirSync(path.join(here, folder), { recursive: true })
        .filter((f) => /\.(go|mod)$/.test(f))
        .map((f) => [f, fs.readFileSync(path.join(here, folder, f), "utf8")]),
    ),
  }))
  .filter(({ name }) => name.includes(only));
fs.writeFileSync(path.join(work, "go-packages.json"), JSON.stringify(jobs));

const native = new Map(
  jobs.map(({ name, folder, dir, mode }) => {
    const exe = path.join(bin, name.replace(/\W/g, "-"));
    const cwd = path.join(here, folder, dir);
    const build = mode === "run" ? ["build"] : ["test", "-c", "-vet=off"];
    const built = spawnSync("go", [...build, "-o", exe, "."], { cwd, encoding: "utf8" });
    if (built.status !== 0) return [name, { code: "build", stdout: "", stderr: built.stderr }];
    const args = mode === "run" ? [] : ["-test.v"];
    const ran = spawnSync(exe, args, { cwd, encoding: "utf8", timeout: 20_000 });
    return [name, { code: ran.status, stdout: ran.stdout, stderr: ran.stderr }];
  }),
);
const times = (s) => s.replace(/\(\d+\.\d+s\)/g, "(time)");
/** An error's messages and the program's own lines, without folders or addresses. */
const errors = (s, name) =>
  times(s)
    .split("\n")
    .map((l) => l.trim().replace(/ \+0x[0-9a-f]+$/, ""))
    .map((l) => l.replace(/^\S*?(\w+\.go:\d+)/, "$1"))
    .filter((l) => /^(panic:|fatal error)|^(solution|server|cart|item|first|second|main)\w*\.go:/.test(l))
    // A deadlock found by our page has no stack. An outside package gets a message of the go command's, not the compiler's.
    .filter((l) => !name.includes("deadlock") || !l.includes(".go:"))
    .map((l) => (name.includes("outside-package") ? l.replace(/: .*/, "") : l));

const base = await listen();
const url = `${base}/app?t=go-packages.js`;
let browser;
let version;
let messages = [];
let timedOut = false;
if (which === "safari") {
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
  console.log(`largest page process after the last job: ${JSON.stringify(safariMemory())} MB`);
} else {
  browser =
    which === "chrome"
      ? await chromium.launch({ channel: "chrome" })
      : await { firefox, webkit }[which].launch();
  version = browser.version();
  const page = await browser.newPage();
  page.on("console", (m) => console.log(`[console] ${m.text().slice(0, 400)}`));
  await page.goto(url);
  await page
    .waitForFunction(() => window.msgs.some((m) => m.done), null, { timeout: 300_000, polling: 200 })
    .catch(() => (timedOut = true));
  messages = await page.evaluate(() => window.msgs);
}
console.log(`${which} ${version}, load ${os.loadavg()[0].toFixed(1)}${timedOut ? ", TIMED OUT" : ""}`);

let wrong = timedOut ? 1 : 0;
const ms = (n) => (n === undefined ? "-" : String(Math.round(n))).padStart(5);
for (const m of messages.filter((m) => m.name)) {
  const want = native.get(m.name);
  const differs = [];
  if (m.failed !== undefined) differs.push(m.failed);
  else {
    if (m.code !== want.code) differs.push(`exit ${String(m.code)}, not ${String(want.code)}`);
    if (times(m.stdout) !== times(want.stdout))
      differs.push(`stdout:\n${m.stdout}\n--- not ---\n${want.stdout}`);
    if (errors(m.stderr, m.name).join("\n") !== errors(want.stderr, m.name).join("\n"))
      differs.push(`errors:\n${m.stderr}\n--- not ---\n${want.stderr}`);
  }
  if (differs.length > 0) wrong++;
  console.log(
    `${differs.length > 0 ? "DIFFERS" : "same   "} ${m.name.padEnd(22)} total ${ms(m.total)}  compile ${ms(m.compile)}  link ${ms(m.link)}  run ${ms(m.ms)} ms  packages ${((m.gz ?? 0) / 1e6).toFixed(1)} MB gz`,
  );
  for (const d of differs) console.log(d);
  if (process.env.SHOW) console.log(m.stdout + m.stderr);
}
const ran = messages.filter((m) => m.name).length;
console.log(`${String(ran)} of ${String(jobs.length)} ran, ${String(wrong)} wrong`);
await browser.close();
server.close();
process.exitCode = wrong > 0 || ran < jobs.length ? 1 : 0;
