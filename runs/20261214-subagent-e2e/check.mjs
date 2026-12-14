import { readFileSync } from "node:fs";
const t = readFileSync("scratch/sub.txt", "utf8").trim();
if (t !== "subagent e2e ok") {
  console.error(`unexpected content: ${JSON.stringify(t)}`);
  process.exit(1);
}
console.log("sub ok");
