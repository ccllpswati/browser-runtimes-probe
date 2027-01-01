// Bundles and serves the page, and relays between the people in a room, late by a set time.
//
//   node server.mjs      then open http://127.0.0.1:8950/ and call start({ view: "side", seconds: 20, every: 25,
//                        how: "changes", seed: 1, lines: 70 }) in its console
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

import { build } from "esbuild";
import { WebSocketServer } from "ws";
import * as Y from "yjs";

const here = import.meta.dirname;
const scripts = new Map();
let heard = 0;
/** How long ago the page last said that it's alive, in ms. It does so twice a second. */
export const silence = () => Date.now() - heard;
const server = http.createServer((q, s) => {
  const { pathname } = new URL(q.url, "http://x");
  const send = (type, body) => {
    s.writeHead(200, { "Content-Type": `${type}; charset=utf-8`, "Cache-Control": "no-store" });
    s.end(body);
  };
  if (pathname === "/") return send("text/html", fs.readFileSync(path.join(here, "page.html")));
  if (pathname === "/person") return send("text/html", fs.readFileSync(path.join(here, "person.html")));
  if (pathname === "/alive") {
    heard = Date.now();
    return send("text/plain", "");
  }
  if (scripts.has(pathname)) return send("text/javascript", scripts.get(pathname));
  s.writeHead(404);
  s.end();
});

// A message is one byte for what it's about (0 the code, 1 the comments and marks, 2 the cursors), then the update.
const rooms = new Map();
new WebSocketServer({ server }).on("connection", (ws, q) => {
  const { searchParams } = new URL(q.url, "http://x");
  const name = searchParams.get("room");
  const delay = Number(searchParams.get("delay"));
  const room = rooms.get(name) ?? { people: new Set(), docs: [new Y.Doc(), new Y.Doc()] };
  rooms.set(name, room);
  room.people.add(ws);
  room.docs.forEach((doc, i) => ws.send(Buffer.concat([Buffer.from([i]), Y.encodeStateAsUpdate(doc)])));
  ws.on("message", (data) => {
    if (data[0] < 2) Y.applyUpdate(room.docs[data[0]], data.subarray(1));
    setTimeout(() => room.people.forEach((p) => p !== ws && p.readyState === 1 && p.send(data)), delay);
  });
  ws.on("error", () => {});
  ws.on("close", () => {
    room.people.delete(ws);
    if (room.people.size === 0) rooms.delete(name);
  });
});

export async function listen(port = Number(process.env.PORT ?? 8950)) {
  const { outputFiles } = await build({
    entryPoints: [path.join(here, "page.js"), path.join(here, "person.js")],
    bundle: true,
    format: "esm",
    target: "es2023",
    write: false,
    outdir: "/",
  });
  for (const f of outputFiles) scripts.set(`/${path.basename(f.path)}`, f.text);
  await new Promise((resolve, reject) => server.on("error", reject).listen(port, "127.0.0.1", resolve));
  return `http://127.0.0.1:${String(port)}`;
}
export const stop = () => {
  server.close();
  server.closeAllConnections();
};
if (process.argv[1] === import.meta.filename) console.log(await listen());
