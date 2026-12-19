// The app page's side of linux-lab.mjs over WebDriver: calls start and their answers wait to be collected, so that a
// long call doesn't hold up the terminals' output.
// Only a new page has a new mark. performance.timeOrigin also moves in Safari when the computer's clock is corrected.
window.mark = String(Math.random());
window.events = [];
window.saved = {};
window.isReady = false;
const names = new Map();
addEventListener("message", ({ data }) => {
  if (data.ready) window.isReady = true;
  else if (data.id) {
    const { id, error } = data;
    let { answer } = data;
    if (answer?.bytes) {
      const { bytes, ...rest } = answer;
      window.saved[names.get(id)] = bytes;
      answer = rest;
    }
    window.events.push({ id, answer, error });
  } else window.events.push(data);
});
window.begin = (id, op, args) => {
  names.set(id, args.name);
  if (args.restore) args = { ...args, restore: window.saved[args.restore] };
  frames[0].postMessage({ id, op, args }, "*");
};
window.restart = () => {
  window.isReady = false;
  frames[0].postMessage("restart", "*");
};
