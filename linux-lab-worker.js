// A Linux machine in a Worker of the sandboxed frame, told what to do by linux-lab.mjs.
const H = new URL(import.meta.url).origin;
const P = H + "/f/unkernel/package/dist/";
let uk, vm, options;
const terminals = new Map();
// Not through a Blob: WebKit can't read one's contents in a Worker of a sandboxed frame (NotReadableError).
const inPieces = (bytes) =>
  new ReadableStream({
    pull(c) {
      if (bytes.length === 0) return c.close();
      c.enqueue(bytes.slice(0, 1 << 20));
      bytes = bytes.subarray(1 << 20);
    },
  });
// Safari leaves the message out of an error's stack, and gives some errors no stack at all.
const describe = (e) => `${e?.name}: ${e?.message}\n${e?.stack ?? ""}`;
const peek = (what, b) =>
  postMessage({ note: `${what}: ${b?.length} bytes, starting ${[...(b?.subarray(0, 8) ?? [])].join(" ")}` });

// Saved with its hash, a machine opens over any copy of the image; without, only over the same address.
const IMAGES = {
  alpine: "562fe5903b78ff621cb06ba89c16a07a62eb951fbbad3a2873975a09541c28bc",
  debian: "15c80aff5089bf6cbcd82964bcecafa1bea5086aa526170bcbd4974b947cdf78",
};

// Packages come through the test server; the machine has no other network.
const net = () =>
  uk.fetchRoutes(undefined, {
    "dl-cdn.alpinelinux.org": H + "/up/alpine",
    "deb.debian.org": H + "/up/deb",
    "security.debian.org": H + "/up/debsec",
  });

function watch(name, pty) {
  terminals.set(name, pty);
  (async () => {
    const decoder = new TextDecoder();
    try {
      for await (const bytes of pty.output)
        postMessage({ terminal: name, text: decoder.decode(bytes, { stream: true }) });
      postMessage({ terminal: name, ended: await pty.ended });
    } catch (e) {
      postMessage({ terminal: name, ended: { type: "error", message: String(e) } });
    }
  })();
}

const ops = {
  async boot({ distro, memoryMiB = 512, restore, from, ...rest }) {
    if (from) {
      const r = await fetch(`${H}/f/snap/${from}`);
      postMessage({ note: `fetched ${from}: ${r.status} ${r.headers.get("content-length")}` });
      restore = new Uint8Array(await r.arrayBuffer());
    }
    if (restore) peek("arrived", restore);
    const t = performance.now();
    const arrived = restore?.length;
    if (restore?.[0] === 0x1f)
      restore = new Uint8Array(
        await new Response(inPieces(restore).pipeThrough(new DecompressionStream("gzip"))).arrayBuffer(),
      );
    uk ??= await import(P + "web.mjs");
    const support = await uk.checkSupport();
    if (!support.ok) throw new Error(support.problems.join("; "));
    const log = (line) => postMessage({ log: String(line) });
    options = {
      kernel: P + "unkernel.wasm",
      distro: await uk.openDistroDisk(`${H}/f/images/${distro}.erofs`, { sha256: IMAGES[distro] }),
      memoryMiB,
      log,
      ...rest,
    };
    if (restore) peek("unpacked", restore);
    vm = await uk.createKernel({
      ...options,
      net: net(),
      ...(restore ? { restore: uk.decodeSnapshot(restore) } : {}),
    });
    vm.exited.then((end) => postMessage({ exited: end }));
    return { ms: performance.now() - t, arrived };
  },
  async sh({ command, user = "root", timeout = 60_000 }) {
    const t = performance.now();
    const signal = AbortSignal.timeout(timeout);
    const { stdout, stderr, exitCode } = await vm.exec("sh", ["-c", command], { user, signal });
    return { ms: performance.now() - t, code: exitCode, out: stdout + stderr };
  },
  async open({ name, file, args, ...rest }) {
    const pty = await vm.spawn(file, args, { detachable: true, detachTimeout: 3_600_000, ...rest });
    watch(name, pty);
    return { id: pty.sessionId, pid: pty.pid };
  },
  async attach({ name, session }) {
    watch(name, await vm.attach(session));
  },
  type: ({ name, text }) => terminals.get(name).write(text),
  /** Keeps only one copy at a time besides the machine: a tab that held them all at once crashed at 1 GB of guest. */
  async save({ stop = false, file }) {
    const t = performance.now();
    let snapshot = await vm.snapshot({ stop, forkDisks: true });
    const paused = performance.now() - t;
    const { ttys } = snapshot;
    let encoded = uk.encodeSnapshot(snapshot);
    snapshot = null;
    const size = encoded.length;
    const pieces = inPieces(encoded);
    encoded = null;
    const packed = await new Response(pieces.pipeThrough(new CompressionStream("gzip"))).arrayBuffer();
    const about = { paused, ms: performance.now() - t, size, gzip: packed.byteLength, ttys };
    if (!file) return { ...about, bytes: new Uint8Array(packed) };
    const sent = await fetch(`${H}/f/snap/${file}`, { method: "PUT", body: packed });
    if (!sent.ok) throw new Error(`saving ${file}: ${sent.status}`);
    return about;
  },
  stats: () => ({ memoryMiB: vm.memoryMiB, cpus: vm.stats().cpus }),
};

self.onmessage = async ({ data: { id, op, args } }) => {
  try {
    const answer = (await ops[op](args)) ?? null;
    postMessage({ id, answer }, answer?.bytes ? [answer.bytes.buffer] : []);
  } catch (e) {
    postMessage({ id, error: describe(e) });
  }
};
postMessage({ ready: 1 });
