// A browser driven over WebDriver, which is the only way to drive Safari.
import { execFileSync, spawn } from "node:child_process";

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function openBrowser(which) {
  const port = Number(process.env.DRIVER_PORT ?? 4700);
  const safari = which === "safari";
  // Chrome's driver is for trying this file on a computer without Safari.
  const program = safari ? "safaridriver" : process.env.CHROMEDRIVER;
  const process_ = spawn(program, safari ? ["-p", String(port)] : [`--port=${port}`], { stdio: "inherit" });
  const root = `http://127.0.0.1:${port}`;
  const ask = async (method, path, body) => {
    const r = await fetch(root + path, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
    const { value } = await r.json();
    if (!r.ok) throw new Error(`${value.error}: ${value.message}`);
    return value;
  };
  let session;
  const want = safari
    ? { browserName: "safari" }
    : { browserName: "chrome", "goog:chromeOptions": { args: ["--headless=new", "--no-sandbox"] } };
  for (let tries = 0; !session; tries++) {
    try {
      session = await ask("POST", "/session", { capabilities: { alwaysMatch: want } });
    } catch (e) {
      if (tries === 40) throw e;
      await wait(500);
    }
  }
  const at = `/session/${session.sessionId}`;
  return {
    version: `${which} ${session.capabilities.browserVersion}`,
    goto: (url) => ask("POST", `${at}/url`, { url }),
    run: (script, ...args) => ask("POST", `${at}/execute/sync`, { script, args }),
    async close() {
      await ask("DELETE", at).catch(() => {});
      process_.kill();
    },
  };
}

/**
 * The largest web page process in MB: its resident memory, and its footprint, which is what macOS holds against it
 * and leaves out memory it could take back.
 */
export function safariMemory() {
  if (process.platform !== "darwin") return null;
  const pages = execFileSync("ps", ["-axo", "pid=,rss=,comm="], { encoding: "utf8" })
    .split("\n")
    .filter((l) => l.includes("WebKit.WebContent"))
    .map((l) => l.trim().split(/\s+/))
    .map(([pid, rss]) => ({ pid, now: Math.round(Number(rss) / 1024) }))
    .sort((a, b) => b.now - a.now);
  if (pages.length === 0) return null;
  const [{ pid, now }] = pages;
  try {
    const text = execFileSync("sudo", ["-n", "footprint", "-p", pid], { encoding: "utf8", timeout: 20_000 });
    const size = (name) => {
      const [, n, unit] = new RegExp(`${name}:\\s+([\\d.]+)\\s*(KB|MB|GB)`, "i").exec(text) ?? [];
      return n && Math.round(Number(n) * { KB: 1 / 1024, MB: 1, GB: 1024 }[unit.toUpperCase()]);
    };
    return { now, footprint: size("Footprint"), peak: size("phys_footprint_peak") };
  } catch (e) {
    return { now, footprint: `unknown: ${String(e).slice(0, 80)}` };
  }
}
