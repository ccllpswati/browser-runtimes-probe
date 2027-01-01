// Code to compare: a file of short functions, and the same file changed here and there.
const block = (i) => [
  `export function total${i}(items, rate) {`,
  `    let sum = 0;`,
  `    for (const item of items) {`,
  `        sum += item.price * item.count;`,
  `    }`,
  `    const tax = sum * rate; // step ${i}`,
  `    if (sum > ${100 + i}) {`,
  `        return Math.round(sum + tax);`,
  `    }`,
  `    return sum + tax;`,
  `}`,
  ``,
];
export const before = (lines) => {
  const out = [];
  for (let i = 0; out.length < lines; i++) out.push(...block(i));
  return out.slice(0, lines).join("\n");
};
/** One change in `every` lines, by turns an edited line, a removed one, an added one and two rewritten ones. */
export const after = (lines, every = 40) => {
  const out = before(lines).split("\n");
  let kind = 0;
  for (let i = 5; i < out.length; i += every) {
    if (kind === 0) out[i] = `${out[i].replace("sum", "subtotal")}!`;
    if (kind === 1) out.splice(i, 1);
    if (kind === 2) out.splice(i, 0, `    console.log("checked ${i}");`);
    if (kind === 3) out.splice(i, 2, `    const other${i} = await fetchRates(${i});`, `    use(other${i});`);
    kind = (kind + 1) % 4;
  }
  return out.join("\n");
};
