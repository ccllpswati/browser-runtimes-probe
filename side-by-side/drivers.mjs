// Two ways to drive a browser, with the same few calls: Playwright, and WebDriver, which is the only one for Safari.
//
//   goto(url)   run(script, ...args)   type(text), into the first person's editor   close()
//
// Calls may never come back when a page is frozen, so whoever calls them keeps the time. `close` always comes back, and
// kills what doesn't go by itself; its argument says that the page is frozen.
import { execFileSync, spawn } from "node:child_process";

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const within = (promise, ms) =>
  Promise.race([promise.then(() => true).catch(() => false), wait(ms).then(() => false)]);

export async function openPlaywright(which) {
  const { chromium, firefox, webkit } = await import("@playwright/test");
  const type = { chrome: chromium, firefox, webkit }[which];
  const options = {
    ...(which === "chrome" ? { channel: "chrome" } : {}),
    ...(process.env.BROWSER_AT ? { executablePath: process.env.BROWSER_AT } : {}),
  };
  const server = await type.launchServer(options);
  const browser = await type.connect(server.wsEndpoint());
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  return {
    version: `${which} ${browser.version()}`,
    goto: (url) => page.goto(url),
    run: (script, ...args) => page.evaluate(([s, a]) => new Function(s)(...a), [script, args]),
    type: (text) => page.keyboard.type(text),
    close: async () => void ((await within(server.close(), 5000)) || (await within(server.kill(), 5000))),
  };
}

export async function openWebDriver(which) {
  const safari = which === "safari";
  const port = Number(process.env.DRIVER_PORT ?? 8951);
  const program = safari ? "safaridriver" : (process.env.CHROMEDRIVER ?? "chromedriver");
  const driver = spawn(program, safari ? ["-p", String(port)] : [`--port=${String(port)}`], {
    stdio: ["ignore", "ignore", "inherit"],
  });
  let broken = null;
  driver.on("error", (e) => (broken = e));
  const ask = async (method, path, body, ms = 120_000) => {
    const r = await fetch(`http://127.0.0.1:${String(port)}${path}`, {
      method,
      signal: AbortSignal.timeout(ms),
      ...(body ? { body: JSON.stringify(body), headers: { "Content-Type": "application/json" } } : {}),
    });
    const { value } = await r.json();
    if (!r.ok) throw new Error(`${value.error}: ${value.message}`);
    return value;
  };
  const want = safari
    ? { browserName: "safari" }
    : { browserName: "chrome", "goog:chromeOptions": { args: ["--headless=new", "--no-sandbox"] } };
  let session;
  const giveUp = Date.now() + 90_000;
  while (!session) {
    try {
      session = await ask("POST", "/session", { capabilities: { alwaysMatch: want } }, 30_000);
    } catch (e) {
      if (broken || Date.now() > giveUp) {
        driver.kill("SIGKILL");
        throw broken ?? e;
      }
      await wait(500);
    }
  }
  const at = `/session/${session.sessionId}`;
  await ask("POST", `${at}/window/rect`, { width: 1400, height: 900 }).catch(() => {});
  let inFrame = false;
  return {
    version: `${which} ${session.capabilities.browserVersion}`,
    goto: (url) => ask("POST", `${at}/url`, { url }),
    run: (script, ...args) => ask("POST", `${at}/execute/sync`, { script, args }),
    async type(text) {
      if (!inFrame) await ask("POST", `${at}/frame`, { id: 0 });
      inFrame = true;
      const actions = [...text].flatMap((value) => [
        { type: "keyDown", value },
        { type: "keyUp", value },
      ]);
      await ask("POST", `${at}/actions`, { actions: [{ type: "key", id: "keys", actions }] });
    },
    async close(frozen) {
      const closed = await within(ask("DELETE", at, null, 10_000), 10_000);
      driver.kill("SIGKILL");
      // safaridriver can't end a session whose page is frozen. Only on a test machine: elsewhere this would close the
      // windows of whoever works there.
      if (safari && process.env.CI && (frozen || !closed)) {
        stop("pkill", "-9", "-x", "Safari");
        stop("pkill", "-9", "-f", "com.apple.WebKit.WebContent");
      }
      if (!safari && !closed) stop("kill", "-9", String(session.capabilities["goog:processID"]));
      if (safari) await wait(1000);
    },
  };
}

function stop(program, ...args) {
  try {
    execFileSync(program, args, { stdio: "ignore" });
  } catch {
    // It had gone already.
  }
}
