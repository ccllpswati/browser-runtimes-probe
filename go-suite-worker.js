// Compiles, links and runs each program of go-programs/ with Go's own tools, all in this Worker.
const P = new URL(import.meta.url).origin + "/f/goc/";
const enc = new TextEncoder();
const files = new Map();
let step = "starting";
// Safari leaves the message out of an error's stack, and gives some errors no stack at all.
const describe = (e) => `${e?.name}: ${e?.message}\n${e?.stack ?? ""}`;
let fds, next, out, stdin, pending;

const fail = (code) => Object.assign(new Error(code), { code });
const norm = (p) => {
  const parts = [];
  for (const s of (p.startsWith("/") ? p : "/w/" + p).split("/")) {
    if (s === "..") parts.pop();
    else if (s && s !== ".") parts.push(s);
  }
  return "/" + parts.join("/");
};
const DIRS = new Set(["/", "/tmp", "/w"]);
const put = (p, data) => {
  const b = typeof data === "string" ? enc.encode(data) : data;
  files.set(p, { b, n: b.length });
};
const stat = (p) => {
  const dir = DIRS.has(p);
  const f = files.get(p);
  if (!dir && !f) throw fail("ENOENT");
  return {
    ...{ dev: 1, ino: 1, nlink: 1, uid: 0, gid: 0, rdev: 0, blksize: 4096, blocks: 0 },
    ...{ atimeMs: 0, mtimeMs: 0, ctimeMs: 0 },
    mode: dir ? 0o40755 : 0o100644,
    size: dir ? 0 : f.n,
    isDirectory: () => dir,
  };
};
const grow = (f, n) => {
  if (n <= f.b.length) return;
  const b = new Uint8Array(Math.max(f.b.length * 2, n, 65536));
  b.set(f.b.subarray(0, f.n));
  f.b = b;
};
// Every call answers in a microtask and is counted, so a program waiting for one isn't taken for a deadlock.
const later =
  (f) =>
  (...args) => {
    const done = args.pop();
    let answer;
    try {
      answer = [null, f(...args)];
    } catch (e) {
      answer = [e];
    }
    pending++;
    queueMicrotask(() => {
      pending--;
      done(...answer);
    });
  };
globalThis.fs = {
  constants: {
    O_WRONLY: 1,
    O_RDWR: 2,
    O_CREAT: 64,
    O_EXCL: 128,
    O_TRUNC: 512,
    O_APPEND: 1024,
    O_DIRECTORY: 65536,
  },
  writeSync(fd, b) {
    out.push([fd, b.slice()]);
    return b.length;
  },
  write: later((fd, b, from, length, at) => {
    const bytes = b.subarray(from, from + length);
    if (fd < 3) {
      out.push([fd, bytes.slice()]);
      return length;
    }
    const h = fds.get(fd);
    const pos = at ?? h.pos;
    grow(h.file, pos + length);
    h.file.b.set(bytes, pos);
    h.file.n = Math.max(h.file.n, pos + length);
    if (at === null) h.pos += length;
    return length;
  }),
  read: later((fd, b, from, length, at) => {
    const h = fd === 0 ? stdin : fds.get(fd);
    const pos = at ?? h.pos;
    const n = Math.max(0, Math.min(length, h.file.n - pos));
    b.set(h.file.b.subarray(pos, pos + n), from);
    if (at === null) h.pos += n;
    return n;
  }),
  open: later((path, flags) => {
    const p = norm(path);
    if (!files.has(p) && !DIRS.has(p)) {
      if (!(flags & 64)) throw fail("ENOENT");
      put(p, "");
    } else if (flags & 512) put(p, "");
    fds.set(next, { path: p, pos: 0, file: files.get(p) ?? { b: new Uint8Array(0), n: 0 } });
    return next++;
  }),
  close: later((fd) => void fds.delete(fd)),
  fstat: later((fd) => stat(fds.get(fd).path)),
  stat: later((p) => stat(norm(p))),
  lstat: later((p) => stat(norm(p))),
  ftruncate: later((fd, n) => {
    const f = fds.get(fd).file;
    grow(f, n);
    f.n = n;
  }),
  unlink: later((p) => void files.delete(norm(p))),
  rename: later((a, b) => {
    files.set(norm(b), files.get(norm(a)));
    files.delete(norm(a));
  }),
  readdir: later(() => []),
  readlink: later(() => {
    throw fail("EINVAL");
  }),
  ...Object.fromEntries(
    ["mkdir", "rmdir", "truncate", "fsync", "chmod", "fchmod", "utimes"].map((name) => [
      name,
      later(() => {}),
    ]),
  ),
};
globalThis.process = {
  ...{ getuid: () => 0, getgid: () => 0, geteuid: () => 0, getegid: () => 0, getgroups: () => [] },
  ...{ pid: 1, ppid: 1, umask: () => 0, cwd: () => "/w", chdir() {} },
};
globalThis.path = { resolve: (...parts) => norm(parts.join("/")) };

/** Runs one Go program: a tool, or the candidate's. */
async function run(module, argv, input = "") {
  fds = new Map();
  next = 10;
  out = [];
  pending = 0;
  const bytes = enc.encode(input);
  stdin = { pos: 0, file: { b: bytes, n: bytes.length } };
  const go = new Go();
  go.argv = argv;
  go.env = { GOOS: "js", GOARCH: "wasm", GOROOT: "/go", TMPDIR: "/tmp", HOME: "/w" };
  let code = 0;
  go.exit = (c) => (code = c);
  const instance = await WebAssembly.instantiate(module, go.importObject);
  const t = performance.now();
  let stuck = false;
  await new Promise((resolve, reject) => {
    // Go leaves deadlocks to the page, since an event might still wake it. Here only a timer or a file call could.
    const check = () => {
      if (go.exited || go._scheduledTimeouts.size > 0 || pending > 0) return;
      stuck = true;
      resolve();
    };
    const resume = go._resume.bind(go);
    go._resume = () => {
      resume();
      check();
    };
    go.run(instance).then(resolve, reject);
    check();
  });
  if (stuck) {
    code = 2;
    out.push([2, enc.encode("fatal error: all goroutines are asleep - deadlock!\n")]);
  }
  // Not through a Blob: WebKit can't read one's contents in a Worker of a sandboxed frame (NotReadableError).
  const text = (fd) => {
    const decoder = new TextDecoder();
    const parts = out.filter(([to]) => to === fd).map(([, b]) => decoder.decode(b, { stream: true }));
    return parts.join("") + decoder.decode();
  };
  return { code, ms: performance.now() - t, stdout: text(1), stderr: text(2) };
}

async function goRun(compile, link, source, input) {
  const t = performance.now();
  put("/w/main.go", source);
  const flags = ["-p", "main", "-complete", "-trimpath", "/w=>", "-importcfg", "/w/importcfg", "-pack"];
  step = `compiling, ${source.length} characters`;
  const compiled = await run(compile, ["compile", "-o", "/w/main.a", ...flags, "/w/main.go"]);
  if (compiled.code !== 0)
    return {
      ...compiled,
      code: "build",
      stdout: "",
      stderr: compiled.stdout + compiled.stderr,
      total: performance.now() - t,
    };
  step = "linking";
  const linked = await run(link, [
    "link",
    "-o",
    "/w/a.wasm",
    "-importcfg",
    "/w/linkcfg",
    "-s",
    "-w",
    "/w/main.a",
  ]);
  if (linked.code !== 0) throw new Error(`link: ${linked.stdout}${linked.stderr}`);
  const program = files.get("/w/a.wasm");
  step = `loading the program, ${program.n} bytes`;
  const module = await WebAssembly.compile(program.b.slice(0, program.n));
  step = "running the program";
  const ran = await run(module, ["main"], input);
  return {
    ...ran,
    compile: compiled.ms,
    link: linked.ms,
    size: program.n,
    total: performance.now() - t,
  };
}

self.onmessage = async ({ data: { tools, programs } }) => {
  try {
    step = "importing wasm_exec.js";
    await import(P + "wasm_exec.js");
    step = "unpacking the packages";
    for (const [name, bytes] of tools.packages) put(`/pkg/${name}.a`, bytes);
    const config = tools.packages.map(([name]) => `packagefile ${name}=/pkg/${name}.a\n`).join("");
    put("/w/importcfg", config);
    put("/w/linkcfg", config + "packagefile main=/w/main.a\n");
    for (const { name, source, input } of programs)
      postMessage({ name, ...(await goRun(tools.compile, tools.link, source, input)) });
    postMessage({ done: 1 });
  } catch (e) {
    postMessage({ failed: `while ${step}: ${describe(e)}`, done: 1 });
  }
};
postMessage({ ready: 1 });
