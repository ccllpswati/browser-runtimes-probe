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

/** The largest web page process now, in MB, as macOS counts resident memory. */
export function safariMemory() {
  if (process.platform !== "darwin") return null;
  const sizes = execFileSync("ps", ["-axo", "rss=,comm="], { encoding: "utf8" })
    .split("\n")
    .filter((l) => l.includes("WebKit.WebContent"))
    .map((l) => Number.parseInt(l.trim(), 10) / 1024);
  return sizes.length > 0 ? { now: Math.round(Math.max(...sizes)) } : null;
}
