// In the runner's frame: loads Go's tools once, then runs the programs in one Worker, or with ?x=fresh in a new one
// each, so that a finished run's memory goes with it.
const P = new URL("/f/goc/", import.meta.url).href;
const at = new URL("go-suite-worker.js", import.meta.url).href;
const say = (m) => parent.postMessage(m, "*");

function run(tools, programs) {
  return new Promise((resolve) => {
    const t = performance.now();
    // Through a data: module, since a Worker can't start from another origin's address.
    const worker = new Worker(`data:text/javascript,import ${JSON.stringify(at)}`, { type: "module" });
    const end = () => {
      worker.terminate();
      resolve();
    };
    worker.onmessageerror = () => say({ failed: "a message could not be read" });
    worker.onerror = (e) => {
      say({ failed: `worker: ${e.message}` });
      end();
    };
    worker.onmessage = ({ data }) => {
      if (data.ready) worker.postMessage({ tools, programs });
      else if (data.done) {
        if (data.failed !== undefined) say({ failed: data.failed });
        end();
      } else say(programs.length > 1 ? data : { ...data, total: performance.now() - t });
    };
  });
}

const programs = await (await fetch(new URL("/f/go-programs.json", import.meta.url))).json();
const t = performance.now();
const [compile, link] = await Promise.all(
  ["compile.wasm", "link.wasm"].map((f) => WebAssembly.compileStreaming(fetch(P + f))),
);
const list = (await (await fetch(P + "list.txt")).text()).trim().split("\n");
const packages = await Promise.all(
  list.map(async (name) => [name, new Uint8Array(await (await fetch(`${P}pkg/${name}.a`)).arrayBuffer())]),
);
const tools = { compile, link, packages };
say({ loaded: performance.now() - t });
if (new URLSearchParams(location.search).get("x") === "fresh")
  for (const program of programs) await run(tools, [program]);
else await run(tools, programs);
say({ done: 1 });
