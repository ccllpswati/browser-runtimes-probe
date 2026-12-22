// In the runner's frame: each job of go-packages.json in a Worker of its own, fetching only the packages it imports.
const P = new URL("/f/", import.meta.url).href;
const at = new URL("go-packages-worker.js", import.meta.url).href;
const say = (m) => parent.postMessage(m, "*");
const text = async (f) => (await fetch(P + f)).text();

const [compile, link] = await Promise.all(
  ["compile.wasm", "link.wasm"].map((f) => WebAssembly.compileStreaming(fetch(`${P}goc/${f}`))),
);
const std = new Map(
  (await text("gostd/sizes.txt"))
    .trim()
    .split("\n")
    .map((l) => l.split("|"))
    .map(([name, , gz, deps]) => [name, { gz: Number(gz), deps: deps.split(" ") }]),
);
const fetched = new Map();
const TESTS = ["io", "os", "reflect", "regexp", "testing", "time"];

for (const job of JSON.parse(await text("go-packages.json"))) {
  const wanted = new Set(["runtime", ...(job.mode === "test" ? TESTS : [])]);
  for (const [path, source] of Object.entries(job.sources))
    if (path.endsWith(".go") && (job.mode === "test" || !path.endsWith("_test.go")))
      for (const [, name] of source.matchAll(/^(?:import)?\s*(?:[\w.]+\s+)?"([^"\n]+)"$/gm)) wanted.add(name);
  for (const name of [...wanted]) for (const d of std.get(name)?.deps ?? []) wanted.add(d);
  const names = [...wanted].filter((n) => std.has(n));
  const missing = names.filter((n) => !fetched.has(n));
  await Promise.all(
    missing.map(async (n) =>
      fetched.set(n, new Uint8Array(await (await fetch(`${P}gostd/pkg/${n}.a`)).arrayBuffer())),
    ),
  );
  const gz = names.reduce((sum, n) => sum + std.get(n).gz, 0);
  const packages = new Map(names.map((n) => [n, fetched.get(n)]));
  const t = performance.now();
  await new Promise((resolve) => {
    const worker = new Worker(`data:text/javascript,import ${JSON.stringify(at)}`, { type: "module" });
    worker.onerror = (e) => {
      say({ name: job.name, failed: `worker: ${e.message}` });
      resolve();
    };
    worker.onmessage = ({ data }) => {
      if (data.ready) return worker.postMessage({ tools: { compile, link, packages }, job });
      say({ ...data, gz, total: performance.now() - t });
      worker.terminate();
      resolve();
    };
  });
}
say({ done: 1 });
