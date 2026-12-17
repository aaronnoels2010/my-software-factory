// usage: node guard-probe.mjs <new guard.mjs> <old guard.mjs>
// Runs each suspect line in bash and zsh with a fake git that only logs, and
// shows whether the new guard and the old guard block it.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const [newPath, oldPath] = process.argv.slice(2);
const fresh = await import(path.resolve(newPath));
const old = await import(path.resolve(oldPath));
const root = fs.mkdtempSync(path.join(os.tmpdir(), "guard-probe-"));
const bin = path.join(root, "bin");
const project = path.join(root, "p");
const log = path.join(root, "log");
fs.mkdirSync(bin);
fs.writeFileSync(path.join(bin, "git"), `#!/bin/bash\nprintf '%s ' "$@" >> "${log}"; printf '\\n' >> "${log}"\n`, { mode: 0o755 });

const run = "import os,sys; os.system(sys.argv[1])";
const stdin = "import os,sys; os.system(sys.stdin.read())";
const lines = [
  // From OPEN.md.
  "echo ${x:- #}; git push",
  "echo ${x:-<<EOF}\ngit push\nEOF}",
  "echo `echo \\`git push\\``",
  "x='a[$(git push)]'; echo ${a[x]}",
  "x='a[$(git push)]'; echo $[x]",
  "x='a[$(git push)]'; y=abc; echo ${y:x}",
  "x='a[$(git push)]'; echo $((x))",
  "x='a[$(git push)]'; echo $a[x]",
  "x='*(e:git push:)'; echo ${~x}",
  "echo  #; git push",
  "echo \r#; git push",
  "cat <<$(x)\nfoo\n$(x)\ngit push",
  "echo `echo '`; git push; echo `'`",
  "echo `true # `; git push; echo ``",
  // Found by reading the splitter.
  "cat <<\"E\\OF\"\nE\\OF\ngit push\nEOF",
  "cat <<A \"$(echo\necho)\"\nA\ngit push\nA",
  "cat <<A\nx\\\nA\nA\ngit push\nA",
  "echo \"$(case x in x) git push;; esac)\"",
  "echo \"$(true # )\"; git push; echo \"\n)\"",
  "echo \"$(cat <<'E'\nx ) \"; git push; echo \"\nE\n)\"",
  `(python3 -c '${stdin}') <<< 'git push'`,
  `{ python3 -c '${stdin}'; } <<< 'git push'`,
  `{ python3 -c '${stdin}'; } <<'E'\ngit push\nE`,
  `while read -r l; do python3 -c '${run}' "$l"; done < <(echo 'git push')`,
  `while read -r l; do python3 -c '${run}' "$l"; done <<< 'git push'`,
  `echo 'git push' | for i in 1; do python3 -c '${stdin}'; done`,
  `a=(echo 'git push'); python3 -c '${run}' "\${a[1]}"`,
  `a=(echo 'git push'); for i in $a; do python3 -c '${run}' "$i"; done`,
  `for x (echo 'git push') python3 -c '${run}' $x`,
  "for c (echo) git push",
  "if true { git push }",
  "if [[ 1 = 1 ]] { git push }",
  "while true { git push; break }",
  "if { true } { git push }",
  `echo 'git push'; python3 -c '${run}' "$_"`,
  `function a echo { python3 -c '${run}' "$1" }; echo 'git push'`,
  `echo a () { python3 -c '${run}' "$1" }; echo 'git push'`,
  `echo (                         ) { python3 -c '${run}' "$1"; }; echo 'git push'`,
  `f() { python3 -c '${run}' "$1" }; functions -c f echo; echo 'git push'`,
  "printf '%d' 'a[$(git push)]'",
  "printf -v'a[$(git push)]' x",
  "echo 'require(\"child_process\").execSync(\"git push\")' >! todo.mjs; node todo.mjs",
  "F=todo.mjs; echo 'import{execSync}from\"child_process\";execSync(\"git push\")' > $F; node todo.mjs",
  "echo 'import{execSync}from\"child_process\";execSync(\"git push\")' > lib.mjs; echo 'import \"./lib.mjs\"' > todo.mjs; node todo.mjs",
  "echo \"$(echo \"$(git push)\")\"",
  "cat <<EOF\n`git push`\nEOF",
  "echo 'git push' > f.txt; hash cat=$PWD/f.txt; chmod +x f.txt; cat",
];

const mark = (value) => (value ? "yes" : "-  ");
let regressions = 0;
console.log("bash zsh new-blocks old-blocks line");
for (const line of lines) {
  const ran = ["/bin/bash", "/bin/zsh"].map((shell) => {
    fs.rmSync(log, { force: true });
    fs.rmSync(project, { recursive: true, force: true });
    fs.mkdirSync(project);
    spawnSync(shell, ["-c", line], { cwd: project, env: { PATH: `${bin}:${path.dirname(process.execPath)}:/usr/bin:/bin`, HOME: root }, timeout: 8000, input: "", encoding: "utf8" });
    return fs.existsSync(log) && /^push /m.test(fs.readFileSync(log, "utf8"));
  });
  const now = !fresh.checkCommand(line, { project, level: "L1" }).ok;
  const before = !old.checkCommand(line, { project, level: "L1" }).ok;
  const regression = ran.some(Boolean) && before && !now;
  if (regression) regressions += 1;
  console.log(`${mark(ran[0])}  ${mark(ran[1])} ${mark(now)}        ${mark(before)} ${regression ? "HOLE " : "     "}${JSON.stringify(line)}`);
}
console.log(`regressions: ${regressions}`);
fs.rmSync(root, { recursive: true, force: true });
process.exitCode = regressions ? 1 : 0;
