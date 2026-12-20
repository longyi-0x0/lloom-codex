import { readFileSync } from "node:fs";
import { Resvg } from "@resvg/resvg-js";

const [mode, size] = process.argv.slice(2);
const svg = readFileSync(0, "utf8");
process.stdout.write(new Resvg(svg, {
  fitTo: { mode, value: Number(size) },
}).render().asPng());
