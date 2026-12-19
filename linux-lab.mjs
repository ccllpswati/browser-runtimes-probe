// Opens machines for the Linux tests. The page keeps each saved machine, since the sandboxed frame has no storage.
import fs from "node:fs";

import { chromium, firefox, webkit } from "@playwright/test";

import { listen, server } from "./server.mjs";
import { openBrowser, safariMemory } from "./webdriver.mjs";

const PLAYWRIGHT = {
  chrome: () => chromium.launch({ channel: "chrome" }),
  firefox: () => firefox.launch(),
  webkit: () => webkit.launch(),
};
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function lab(which = "chrome") {
  if (!PLAYWRIGHT[which]) return driven(which);
  const base = await listen();
  const browser = await PLAYWRIGHT[which]();
  return {
    version: `${which} ${browser.version()}`,
    machine: () => machine(browser, base),
    /** The largest tab now and at its peak, in MB. Chrome only. */
    async memory() {
      if (which !== "chrome" || process.platform !== "linux") return null;
      const { processInfo } = await (await browser.newBrowserCDPSession()).send("SystemInfo.getProcessInfo");
      const of = (id, key) =>
        Number(
          new RegExp(`${key}:\\s+(\\d+)`).exec(fs.readFileSync(`/proc/${String(id)}/status`, "utf8"))?.[1],
        ) / 1024;
      const tabs = processInfo.filter((p) => p.type === "renderer").map((p) => p.id);
      return {
        now: Math.round(Math.max(...tabs.map((id) => of(id, "VmRSS")))),
        peak: Math.round(Math.max(...tabs.map((id) => of(id, "VmHWM")))),
      };
    },
    async close() {
      await browser.close();
      server.close();
    },
  };
}

async function machine(browser, base) {
  const page = await browser.newPage();
  const problems = [];
  const listeners = new Set();
  page.on("crash", () => problems.push("the tab crashed"));
  page.on("pageerror", (e) => problems.push(String(e)));
  await page.exposeFunction("report", (m) => {
    if (m.note) console.log(`  (${m.note})`);
    if (m.broken || m.exited) problems.push(JSON.stringify(m));
    for (const listener of listeners) listener(m);
  });
  await page.addInitScript(() => {
    if (window !== window.top) return;
    const waiting = new Map();
    window.saved = {};
    window.ready = new Promise((resolve) => waiting.set("ready", resolve));
    addEventListener("message", ({ data }) => {
      if (data.ready) waiting.get("ready")();
      else if (data.id) {
        waiting.get(data.id)(data);
        waiting.delete(data.id);
      } else window.report(data);
    });
    let last = 0;
    window.call = async (op, args) => {
      const id = ++last;
      if (args.restore) args = { ...args, restore: window.saved[args.restore] };
      const { answer, error } = await new Promise((resolve) => {
        waiting.set(id, resolve);
        frames[0].postMessage({ id, op, args }, "*");
      });
      if (error) throw new Error(error);
      if (!answer?.bytes) return answer;
      const { bytes, ...rest } = answer;
      window.saved[args.name] = bytes;
      return rest;
    };
    window.restart = () => {
      window.ready = new Promise((resolve) => waiting.set("ready", resolve));
      frames[0].postMessage("restart", "*");
      return window.ready;
    };
  });
  await page.goto(`${base}/app?t=linux-lab.js`);
  await page.evaluate(() => window.ready);
  return {
    problems,
    call: (op, args = {}) => page.evaluate(([o, a]) => window.call(o, a), [op, args]),
    restart: () => page.evaluate(() => window.restart()),
    listen: (listener) => listeners.add(listener),
    close: () => page.close(),
  };
}

/** The same over WebDriver, one machine at a time. */
async function driven(which) {
  const base = await listen();
  const browser = await openBrowser(which);
  return {
    version: browser.version,
    memory: async () => safariMemory(),
    async close() {
      await browser.close();
      server.close();
    },
    async machine() {
      await browser.goto(`${base}/app?t=linux-lab.js&lab=1`);
      const mark = await browser.run("return window.mark");
      let origin = await browser.run("return performance.timeOrigin");
      const problems = [];
      const listeners = new Set();
      const waiting = new Map();
      let last = 0;
      let open = true;
      const ready = async () => {
        for (let tries = 0; !(await browser.run("return window.isReady")); tries++) {
          if (tries === 600) throw new Error("the Worker never started");
          await wait(50);
        }
      };
      await ready();
      const fail = (message) => {
        problems.push(message);
        open = false;
        for (const { reject } of waiting.values()) reject(new Error(message));
        waiting.clear();
      };
      const collect = async () => {
        while (open) {
          try {
            const [now, then, events] = await browser.run(
              "return [window.mark ?? null, performance.timeOrigin, (window.events ?? []).splice(0)]",
            );
            // Safari opens a crashed page again by itself.
            if (now !== mark) return fail("the page crashed and was opened again");
            if (Math.abs(then - origin) > 1) {
              console.log(`  (the same page, but its start time moved by ${Math.round(then - origin)} ms)`);
              origin = then;
            }
            for (const e of events) {
              if (e.id) {
                const { resolve, reject } = waiting.get(e.id);
                waiting.delete(e.id);
                if (typeof e.error === "string") reject(new Error(e.error));
                else resolve(e.answer);
                continue;
              }
              if (e.note) console.log(`  (${e.note})`);
              if (e.broken || e.exited) problems.push(JSON.stringify(e));
              for (const listener of listeners) listener(e);
            }
          } catch (e) {
            if (open) return fail(String(e));
          }
          await wait(20);
        }
      };
      const collecting = collect();
      return {
        problems,
        call: (op, args = {}) =>
          new Promise((resolve, reject) => {
            if (!open) return reject(new Error(problems.join("; ")));
            const id = ++last;
            waiting.set(id, { resolve, reject });
            browser.run("window.begin(...arguments)", id, op, args).catch(reject);
          }),
        async restart() {
          await browser.run("window.restart()");
          await ready();
        },
        listen: (listener) => listeners.add(listener),
        async close() {
          open = false;
          await collecting;
          await browser.goto("about:blank");
        },
      };
    },
  };
}
