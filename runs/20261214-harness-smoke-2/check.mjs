import { readFileSync } from "node:fs";
const t = readFileSync("scratch/smoke2.txt", "utf8").trim();
if (t !== "factory smoke 2 ok") {
  console.error(`unexpected content: ${JSON.stringify(t)}`);
  process.exit(1);
}
console.log("smoke 2 ok");
