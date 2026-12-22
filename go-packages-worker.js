// Builds and runs one folder of Go files, or its tests as `go test` would, with Go's own tools.
import { P, describe, files, put, run } from "./go-host.js";

let step = "starting";

/** Comments and the contents of strings blanked out, so that what looks like code in them isn't found. */
const code = (source) =>
  source.replace(/\/\/[^\n]*|\/\*[^]*?\*\/|`[^`]*`|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g, (m) =>
    /^["`]/.test(m) ? m[0] + m.slice(1, -1).replace(/[^\n]/g, " ") + m[0] : m.replace(/[^\n]/g, " "),
  );

function read(path, source) {
  const plain = code(source);
  const imports = [];
  for (const m of plain.matchAll(/^import\s*(\([^)]*\)|[^\n(]*)/gm))
    for (const s of m[1].matchAll(/["`][^"`]*["`]/g)) {
      const at = m.index + m[0].length - m[1].length + s.index;
      imports.push(source.slice(at + 1, at + s[0].length - 1));
    }
  return {
    path,
    imports,
    pkg: /^\s*package\s+(\w+)/m.exec(plain)[1],
    test: path.endsWith("_test.go"),
    tests: [...plain.matchAll(/^func\s+(Test(?![a-z])\w*)\s*\(/gm)].map((m) => m[1]),
  };
}

async function build(tools, { dir, sources, mode }) {
  const module = /^module\s+(\S+)/m.exec(sources["go.mod"])[1];
  const all = Object.keys(sources)
    .filter((p) => p.endsWith(".go"))
    .map((p) => read(p, sources[p]));
  for (const [p, source] of Object.entries(sources)) put(`/w/${p}`, source);
  const folder = (p) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
  const pathOf = (d) => (d === "" ? module : `${module}/${d}`);
  const built = new Map();
  let ms = 0;

  const compile = async (name, group) => {
    const config = [...tools.packages.keys()].map((n) => `packagefile ${n}=/pkg/${n}.a\n`);
    for (const [n, at] of built) config.push(`packagefile ${n}=${at}\n`);
    put("/w/importcfg", config.join(""));
    const out = `/tmp/${String(built.size)}.a`;
    step = `compiling ${name}`;
    const flags = ["-p", name, "-complete", "-trimpath", "/w=>", "-importcfg", "/w/importcfg", "-pack"];
    const ran = await run(tools.compile, ["compile", "-o", out, ...flags, ...group.map((f) => `/w/${f}`)]);
    ms += ran.ms;
    if (ran.code !== 0) throw { build: ran.stdout + ran.stderr };
    built.set(name, out);
  };
  const local = async (group) => {
    for (const path of new Set(group.flatMap((f) => f.imports)))
      if ((path === module || path.startsWith(`${module}/`)) && !built.has(path)) {
        const d = path === module ? "" : path.slice(module.length + 1);
        const needed = all.filter((f) => folder(f.path) === d && !f.test);
        await local(needed);
        await compile(
          path,
          needed.map((f) => f.path),
        );
      }
  };

  const here = all.filter((f) => folder(f.path) === dir);
  const name = pathOf(dir);
  if (mode === "run") {
    const group = here.filter((f) => !f.test);
    await local(group);
    await compile(
      "main",
      group.map((f) => f.path),
    );
  } else {
    const within = here.filter((f) => !f.test || !f.pkg.endsWith("_test"));
    const outside = here.filter((f) => f.test && f.pkg.endsWith("_test"));
    await local(within);
    await compile(
      name,
      within.map((f) => f.path),
    );
    if (outside.length > 0) {
      await local(outside);
      await compile(
        `${name}_test`,
        outside.map((f) => f.path),
      );
    }
    const list = (group, as) =>
      group.flatMap((f) => f.tests.filter((t) => t !== "TestMain").map((t) => `{"${t}", ${as}.${t}},\n`));
    const own = [...list(within, "in"), ...list(outside, "out")].join("");
    const main = [
      [within, "in"],
      [outside, "out"],
    ].find(([group]) => group.some((f) => f.tests.includes("TestMain")))?.[1];
    put(
      "/w/testmain.go",
      [
        `package main`,
        `import ("io"; "os"; "reflect"; "regexp"; "testing"; "time"`,
        `${own.includes(" in.") || main === "in" ? "in" : "_"} ${JSON.stringify(name)}`,
        outside.length > 0 ? `out ${JSON.stringify(`${name}_test`)}` : "",
        `)`,
        // What `go test` links as testing/internal/testdeps, without its fuzzing and profiles.
        `type deps struct{}`,
        `type entry = struct { Parent string; Path string; Data []byte; Values []any; Generation int; IsSeed bool }`,
        `func (deps) ImportPath() string { return ${JSON.stringify(name)} }`,
        `func (deps) ModulePath() string { return ${JSON.stringify(module)} }`,
        `func (deps) MatchString(pat, str string) (bool, error) { return regexp.MatchString(pat, str) }`,
        `func (deps) SetPanicOnExit0(bool) {}`,
        `func (deps) StartCPUProfile(io.Writer) error { return nil }`,
        `func (deps) StopCPUProfile() {}`,
        `func (deps) StartTestLog(io.Writer) {}`,
        `func (deps) StopTestLog() error { return nil }`,
        `func (deps) WriteProfileTo(string, io.Writer, int) error { return nil }`,
        `func (deps) CoordinateFuzzing(time.Duration, int64, time.Duration, int64, int, []entry, []reflect.Type, string, string) error { return nil }`,
        `func (deps) RunFuzzWorker(func(entry) error) error { return nil }`,
        `func (deps) ReadCorpus(string, []reflect.Type) ([]entry, error) { return nil, nil }`,
        `func (deps) CheckCorpus([]any, []reflect.Type) error { return nil }`,
        `func (deps) ResetCoverage() {}`,
        `func (deps) SnapshotCoverage() {}`,
        `func (deps) InitRuntimeCoverage() (string, func(string, string) (string, error), func() float64) { return "", nil, nil }`,
        `func main() {`,
        `m := testing.MainStart(deps{}, []testing.InternalTest{`,
        `${own}}, nil, nil, nil)`,
        main ? `${main}.TestMain(m); _ = os.Exit` : `os.Exit(m.Run())`,
        `}`,
        ``,
      ].join("\n"),
    );
    await compile("main", ["testmain.go"]);
  }
  const config = [...tools.packages.keys()].map((n) => `packagefile ${n}=/pkg/${n}.a\n`);
  for (const [n, at] of built) config.push(`packagefile ${n}=${at}\n`);
  put("/w/linkcfg", config.join(""));
  step = "linking";
  const flags = ["-o", "/tmp/a.wasm", "-importcfg", "/w/linkcfg", "-s", "-w"];
  const linked = await run(tools.link, ["link", ...flags, built.get("main")]);
  if (linked.code !== 0) throw new Error(`link: ${linked.stdout}${linked.stderr}`);
  const program = files.get("/tmp/a.wasm");
  return { program, compile: ms, link: linked.ms };
}

self.onmessage = async ({ data: { tools, job } }) => {
  const t = performance.now();
  // Go's http client uses fetch when there is one, which the page's policy refuses; without it, its own in-memory net.
  delete globalThis.fetch;
  try {
    step = "importing wasm_exec.js";
    await import(P + "wasm_exec.js");
    for (const [name, bytes] of tools.packages) put(`/pkg/${name}.a`, bytes);
    const { program, ...times } = await build(tools, job);
    step = "running";
    const module = await WebAssembly.compile(program.b.slice(0, program.n));
    const ran = await run(module, job.mode === "run" ? ["main"] : ["x.test", "-test.v"]);
    postMessage({ name: job.name, ...ran, ...times, size: program.n, total: performance.now() - t });
  } catch (e) {
    if (e.build !== undefined)
      postMessage({
        name: job.name,
        code: "build",
        stdout: "",
        stderr: e.build,
        total: performance.now() - t,
      });
    else postMessage({ name: job.name, failed: `while ${step}: ${describe(e)}` });
  }
};
postMessage({ ready: 1 });
