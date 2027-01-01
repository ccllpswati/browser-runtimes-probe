// Does a comparison freeze the browser while two people type fast in one file?
//
//   node run.mjs [safari|chromedriver|chrome|firefox|webkit] [rounds] [seconds] [off,own,unified,side] [changes|input|keys]
//
// Each round is a new browser with two people in one page, who edit the same file for some seconds, with two comments in
// it and the first one's cursor in the code. A page that gives no answer for 20 s, and sends nothing to the server by
// itself either, is frozen. PAGE=comments=none or PAGE=cursor=none leaves one of those out; MINUTES ends the run earlier.
import os from "node:os";

import { openPlaywright, openWebDriver } from "./drivers.mjs";
import { listen, silence, stop } from "./server.mjs";

const [which = "safari", rounds = "6", seconds = "20", views = "off,own,unified,side", how = "changes"] =
  process.argv.slice(2);
const names = {
  off: "no comparison",
  own: "one column of our own",
  unified: "the library's one column",
  side: "the library's side by side",
};
const frozenAfter = 20_000;
const end = Date.now() + Number(process.env.MINUTES ?? 600) * 60_000;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const open = () =>
  which === "safari" || which === "chromedriver"
    ? openWebDriver(which.replace("driver", ""))
    : openPlaywright(which);

class NoAnswer extends Error {}
/** What the browser answers, or an error after 20 s without one. */
const answer = (promise) => {
  promise.catch(() => {});
  return Promise.race([
    promise,
    wait(frozenAfter).then(() => {
      throw new NoAnswer();
    }),
  ]);
};

async function round(view, seed) {
  const started = Date.now();
  const so = () => (Date.now() - started) / 1000;
  const out = { view, slowest: 0, last: null };
  let browser;
  let stuck = false;
  try {
    browser = await open();
    version = browser.version;
    await browser.goto(`${base}/?${process.env.PAGE ?? ""}`);
    while (!(await answer(browser.run("return Boolean(window.start)")))) {
      if (so() > 120) throw new Error("the page's script didn't start");
      await wait(50);
    }
    await answer(
      browser.run("return window.start(arguments[0])", {
        ...{ view, how, seed },
        ...{ seconds: Number(seconds), every: 25, lines: 70 },
      }),
    );
    const begun = so();
    for (;;) {
      await wait(200);
      if (how === "keys" && out.last?.stage === "typing") await answer(browser.type("const a = b;  "));
      const asked = Date.now();
      out.last = await answer(browser.run("return top.look()"));
      out.slowest = Math.max(out.slowest, Date.now() - asked);
      if (out.last.stage === "done" || out.last.stage === "broken")
        return { ...out, outcome: out.last.stage };
      // It answers, but what it was asked to do never ends.
      if (so() - begun > Number(seconds) + 60) return { ...out, at: so(), outcome: "never ended" };
    }
  } catch (e) {
    stuck = e instanceof NoAnswer;
    const outcome = !stuck
      ? `failed: ${String(e.message).slice(0, 200)}`
      : silence() > frozenAfter - 2000
        ? "froze"
        : "the driver is stuck";
    return { ...out, at: so(), outcome };
  } finally {
    await browser?.close(stuck);
  }
}

/** What was wrong at the end: both texts, the marked stretches, and the two versions as the page shows them. */
const wrongs = (r) => {
  const { result } = r.last;
  const out = result.sameText ? [] : ["their texts differ"];
  for (const who of ["first", "second"])
    for (const [what, ok] of Object.entries(result[who])) if (!ok) out.push(`${who}: ${what}`);
  return out;
};

/** After how many edits the comparison was wrong, if only until the next. Happens in every browser: the library's fault. */
const untrue = (r) => (r.last?.people ?? []).reduce((n, p) => n + p.untrue, 0);

const base = await listen();
let version = "";
const all = [];
const chosen = views.split(",");
console.log(
  `${which}, ${rounds} rounds of ${seconds} s, ${how}${process.env.PAGE ? `, ${process.env.PAGE}` : ""}, load ${os.loadavg()[0].toFixed(1)} on ${String(os.cpus().length)} cores`,
);
for (let n = 1; n <= Number(rounds); n++)
  for (const view of chosen) {
    if (Date.now() > end) break;
    const r = await round(view, n);
    all.push(r);
    const people = r.last?.people ?? [];
    const edits = people.map((p) => p.edits).join(" and ");
    const notes = [
      r.outcome === "done" ? "" : `given up after ${String(Math.round(r.at ?? 0))} s`,
      `${edits || "no"} edits`,
      `slowest answer ${String(r.slowest)} ms`,
      people[0]?.focused ? "cursor in the code" : "NO CURSOR in the code",
      r.last?.visible === "hidden" ? "page HIDDEN" : "",
      ...(r.outcome === "done" ? wrongs(r).map((w) => `WRONG ${w}`) : []),
      untrue(r) ? `untrue after ${String(untrue(r))} edits` : "",
      r.last?.faults ? `${String(r.last.faults)} errors: ${r.last.errors[0].slice(0, 300)}` : "",
    ];
    const diff = view === "off" ? "" : n % 2 === 0 ? ", lines first" : ", the library's diff";
    console.log(`${String(n)} ${names[view]}${diff}: ${r.outcome}, ${notes.filter(Boolean).join(", ")}`);
  }
stop();

console.log(version);
const rows = chosen.map((view) => {
  const mine = all.filter((r) => r.view === view);
  const done = mine.filter((r) => r.outcome === "done");
  const pace = done.map((r) => Math.min(...r.last.people.map((p) => p.edits)) / Number(seconds));
  const froze = mine.filter((r) => r.outcome === "froze");
  const faulty = mine.filter((r) => r.outcome !== "froze" && r.last?.faults);
  const failed = mine.filter((r) => !["froze", "done", "broken"].includes(r.outcome));
  return {
    comparison: names[view],
    rounds: mine.length,
    froze: froze.length,
    "errors, not frozen": faulty.length,
    "other failures": failed.length,
    "slowest answer, ms": Math.max(0, ...mine.map((r) => r.slowest)),
    "fewest edits a second": pace.length ? Number(Math.min(...pace).toFixed(1)) : "-",
    "edits left untrue": mine.reduce((n, r) => n + untrue(r), 0),
    "true at the end": `${String(done.filter((r) => wrongs(r).length === 0).length)} of ${String(done.length)}`,
  };
});
console.table(rows);
const bad = all.some((r) => r.outcome !== "done" || r.last.faults > 0 || wrongs(r).length > 0);
// Too little typing proves nothing, whatever the reason.
const idle = all.some(
  (r) => r.outcome === "done" && r.last.people.some((p) => p.edits < 2 * Number(seconds)),
);
if (idle) console.log("In some rounds there was hardly any typing, so they say nothing about a freeze.");
process.exit(bad || idle ? 1 : 0);
