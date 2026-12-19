// Test server: an app page, and in it a frame that is sandboxed for running other people's code.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { pipeline } from "node:stream/promises";
const ROOT = path.resolve(process.env.PROBE_WORK ?? "work");
const SCRIPTS = import.meta.dirname;
const PORT = Number(process.env.PROBE_PORT ?? 8799);
const H = `http://localhost:${PORT}`;
const CACHE = ROOT + "/apkcache";
fs.mkdirSync(CACHE, { recursive: true });
const T = {
  ".wasm": "application/wasm",
  ".mjs": "text/javascript",
  ".js": "text/javascript",
  ".html": "text/html",
  ".json": "application/json",
  ".css": "text/css",
};
const UP = {
  "/up/alpine/": "https://dl-cdn.alpinelinux.org/",
  "/up/deb/": "https://deb.debian.org/",
  "/up/debsec/": "https://security.debian.org/",
  "/up/gh/": "https://github.com/",
};
export const log = [];
export const server = http.createServer(async (q, s) => {
  const u = new URL(q.url, H);
  const iso = u.searchParams.get("iso");
  const common = {
    "Access-Control-Allow-Origin": "*",
    "Cross-Origin-Resource-Policy": "cross-origin",
    "Cache-Control": "no-store",
  };
  const isoH =
    iso === "coep"
      ? { "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp" }
      : {};
  if (u.pathname === "/app") {
    const fiso = u.searchParams.get("fiso") || "";
    s.writeHead(200, { ...common, ...isoH, "Content-Type": "text/html" });
    return s.end(
      `<!doctype html><title>app</title><iframe id=r allow="cross-origin-isolated" sandbox="allow-scripts" style="width:900px;height:600px" src="/run/?iso=${iso || ""}&fiso=${fiso}&x=${u.searchParams.get("x") || ""}&t=${u.searchParams.get("t")}"></iframe>${u.searchParams.has("lab") ? '<script src="/f/scripts/lab-page.js"></script>' : "<script>window.msgs=[];onmessage=e=>{msgs.push(e.data)}</script>"}`,
    );
  }
  if (u.pathname === "/run/") {
    const dip =
      u.searchParams.get("fiso") === "dip" ? { "Document-Isolation-Policy": "isolate-and-require-corp" } : {};
    s.writeHead(200, {
      ...common,
      ...isoH,
      ...dip,
      "Content-Type": "text/html",
      "Content-Security-Policy": `sandbox allow-scripts; default-src 'none'; script-src ${H}/f/ 'wasm-unsafe-eval' 'unsafe-eval' data:${u.searchParams.get("x") === "blob" ? " blob:" : ""}; worker-src ${H}/f/ data:${u.searchParams.get("x") === "blob" ? " blob:" : ""}; connect-src ${H}/f/ ${H}/up/; style-src 'unsafe-inline'; frame-ancestors ${H}; base-uri 'none'; form-action 'none'`,
    });
    return s.end(
      `<!doctype html><body><script type=module src="${H}/f/scripts/${u.searchParams.get("t")}"></script>`,
    );
  }
  for (const [p, b] of Object.entries(UP))
    if (u.pathname.startsWith(p)) {
      const rest = u.pathname.slice(p.length);
      const f = path.join(CACHE, encodeURIComponent(p + rest).slice(-200));
      if (!fs.existsSync(f)) {
        const r = await fetch(b + rest);
        if (!r.ok) {
          s.writeHead(r.status, common);
          return s.end();
        }
        fs.writeFileSync(f, Buffer.from(await r.arrayBuffer()));
      }
      return file(q, s, f, common);
    }
  // Saved machines, sent by the Worker: PUT /f/snap/<name>.
  const snap = /^\/f\/snap\/([\w-]+)$/.exec(u.pathname)?.[1];
  if (snap && (q.method === "OPTIONS" || q.method === "PUT")) {
    if (q.method === "PUT") {
      fs.mkdirSync(path.join(ROOT, "snap"), { recursive: true });
      await pipeline(q, fs.createWriteStream(path.join(ROOT, "snap", snap)));
    }
    s.writeHead(204, {
      ...common,
      "Access-Control-Allow-Methods": "PUT",
      "Access-Control-Allow-Headers": "*",
    });
    return s.end();
  }
  if (u.pathname.startsWith("/f/")) {
    const name = decodeURIComponent(u.pathname.slice(3));
    const f = name.startsWith("scripts/")
      ? path.join(SCRIPTS, name.slice("scripts/".length))
      : path.join(ROOT, name);
    if (
      !(f.startsWith(ROOT + "/") || f.startsWith(SCRIPTS + "/")) ||
      !fs.existsSync(f) ||
      fs.statSync(f).isDirectory()
    ) {
      s.writeHead(404, common);
      return s.end();
    }
    return file(q, s, f, { ...common, "Cross-Origin-Embedder-Policy": "require-corp" });
  }
  s.writeHead(404, common);
  s.end();
});
function file(q, s, f, h) {
  const z = fs.statSync(f).size;
  const ct = T[path.extname(f)] || "application/octet-stream";
  const m = /bytes=(\d+)-(\d*)/.exec(q.headers.range || "");
  log.push([q.url, q.headers.range || "", z]);
  const hh = {
    ...h,
    "Content-Type": ct,
    "Accept-Ranges": "bytes",
    "Access-Control-Expose-Headers": "Content-Range,Content-Length,Accept-Ranges,ETag",
  };
  if (q.method === "OPTIONS") {
    s.writeHead(204, { ...hh, "Access-Control-Allow-Headers": "*" });
    return s.end();
  }
  if (m) {
    const a = +m[1],
      b = m[2] ? Math.min(+m[2], z - 1) : z - 1;
    s.writeHead(206, { ...hh, "Content-Range": `bytes ${a}-${b}/${z}`, "Content-Length": b - a + 1 });
    return q.method === "HEAD" ? s.end() : fs.createReadStream(f, { start: a, end: b }).pipe(s);
  }
  s.writeHead(200, { ...hh, "Content-Length": z });
  q.method === "HEAD" ? s.end() : fs.createReadStream(f).pipe(s);
}
export const listen = () => new Promise((r) => server.listen(PORT, "127.0.0.1", () => r(H)));
