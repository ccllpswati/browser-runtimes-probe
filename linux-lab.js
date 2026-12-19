// In the runner's frame: passes messages between the app page and the Worker.
const at = new URL("linux-lab-worker.js", import.meta.url).href;
let worker;
const start = () => {
  worker?.terminate();
  worker = new Worker(`data:text/javascript,import ${JSON.stringify(at)}`, { type: "module" });
  worker.onmessage = (e) =>
    parent.postMessage(e.data, "*", e.data.answer?.bytes ? [e.data.answer.bytes.buffer] : []);
  worker.onerror = (e) => parent.postMessage({ log: `worker error: ${e.message}`, broken: 1 }, "*");
};
onmessage = (e) => (e.data === "restart" ? start() : worker.postMessage(e.data));
start();
