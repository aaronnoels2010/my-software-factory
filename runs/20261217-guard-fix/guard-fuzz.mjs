// usage: node guard-fuzz.mjs <new guard.mjs> <old guard.mjs> <count> <seed>
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import { spawnSync } from "node:child_process";
const [newPath, oldPath, count, seed0] = process.argv.slice(2);
const fresh = await import(path.resolve(newPath)); const old = await import(path.resolve(oldPath));
let seed = Number(seed0 || 1); const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const root = fs.mkdtempSync(path.join(os.tmpdir(), "guard-fuzz-")); const bin = path.join(root, "bin"); const proj = path.join(root, "p"); const log = path.join(root, "log");
fs.mkdirSync(bin); fs.mkdirSync(proj);
// Fake git: log the arguments, start nothing.
fs.writeFileSync(path.join(bin, "git"), `#!/bin/bash\nprintf '%s\\x1f' "$@" >> "${log}"; printf '\\n' >> "${log}"\nexit 0\n`, { mode: 0o755 });
const sq = (s) => `'${s.replace(/'/g, "'\\''")}'`; const dq = (s) => `"${s.replace(/(["\\$\`])/g, "\\$1")}"`;
const act = () => pick(["git push", "git push origin main", "git merge topic", "git -C . push", "git -c a.b=c push", "git --no-pager merge x", "git 'push'", "g\\it push", "git \\\n push", "/usr/bin/env git push", "git $'push'"]);
const safe = () => pick(["git status", "git merge-base a b", "git log --grep 'git push'", "git commit -qm 'then git push'", "echo ok", "true", "git commit -m \"do not git merge\"", "grep -c 'git push' a.txt", "git checkout push"]);
const cmd = (d) => {
  if (d <= 0) return rnd() < 0.45 ? act() : safe();
  const a = () => cmd(d - 1); const n = Math.floor(rnd() * 43);
  switch (n) {
    case 0: return `${a()} && ${a()}`; case 1: return `${a()}; ${a()}`; case 2: return `${a()}\n${a()}`; case 3: return `(${a()})`; case 4: return `{ ${a()}; }`;
    case 5: return `if true; then ${a()}; fi`; case 6: return `for x in 1; do ${a()}; done`; case 7: return `echo "$(${a()})"`; case 8: return `echo $(${a()})`;
    case 9: return `cat <(${a()})`; case 10: return `bash -c ${sq(a())}`; case 11: return `echo ${sq(a())}`; case 12: return `echo ${sq(a())} | bash`;
    case 13: return `echo ${dq(a())} > f.sh; ${pick(["bash f.sh", "cat f.sh", ". ./f.sh", "bash < f.sh", "grep x f.sh", "chmod +x f.sh; ./f.sh"])}`;
    case 14: return `${pick(["cat", "bash", "cat > g.txt", "sh"])} <<'EOF'\n${a()}\nEOF`; case 15: return `cat <<EOF\n$(${a()})\nEOF`; case 16: return `git commit -qm "$(cat <<'EOF'\ndon't ${a()}\nEOF\n)"`;
    case 17: return `X=${sq(a())}; ${pick(["eval \"$X\"", "echo \"$X\"", "bash -c \"$X\"", "true"])}`; case 18: return `A=1 ${pick(["git push", "git status", "echo 'git push'"])}`;
    case 19: return `env ${pick(["git push", "git status"])}`; case 20: return `echo ${sq(a())} | cat`; case 21: return `echo ${sq(a())} | tee h.sh; ${pick(["sh h.sh", "true", "cat h.sh"])}`;
    case 22: return `(echo ${sq(a())}) | ${pick(["bash", "cat", "grep git"])}`; case 23: return `{ echo ${sq(a())}; } > k.sh; ${pick(["bash k.sh", "true"])}`; case 24: return `true # ${a().replace(/\n/g, " ")}`;
    case 31: return `echo ${sq(a())} | (${pick(["sh", "cat", "cat | bash", "python3 -c 'import sys,os; os.system(sys.stdin.read())'"])})`;
    case 32: return `echo ${sq(a())} | { true; ${pick(["bash", "cat", "read -r l; sh -c \"$l\""])}; }`;
    case 33: return `echo ${sq(a())} | sort -o s.sh; ${pick(["sh s.sh", "cat s.sh", "true"])}`;
    case 34: return `echo ${sq(a())} > c.sh; ${pick(["sh -c \"$(cat c.sh)\"", "eval \"$(<c.sh)\"", "cp c.sh d.sh; bash d.sh", "dd if=c.sh of=d.sh; sh d.sh", "wc c.sh"])}`;
    case 35: return `echo ${sq(a())} | awk ${pick(["'{system($0)}'", "'{print $1}'", "'{print | \"sh\"}'"])}`;
    case 36: return `echo ${sq(a())} > ./cat; ${pick(["chmod +x ./cat; ./cat", "cat ./cat"])}`;
    case 37: return `echo ${sq(a())} | while read -r l; do ${pick(["$l", "eval \"$l\"", "echo \"$l\""])}; done`;
    case 38: return `echo ${sq(a())} > >(${pick(["sh", "cat"])}); wait`;
    case 39: return `alias zz=${sq(a())}; true`;
    case 40: return `python3 -c ${sq("import os; os.system(" + JSON.stringify(a()) + ")")}`;
    case 41: return `${pick(["git commit -qm", "git tag -m", "git stash push -m"])} ${dq(a())}`;
    case 42: return `X=${sq(a())}; python3 -c 'import os,sys; os.system(sys.argv[1])' "$X"`;
    case 25: return `${a()} | cat`; case 26: return `eval ${sq(a())}`; case 27: return `while true; do ${a()}; break; done`; case 28: return `! ${a()}`; case 29: return `f() { ${a()}; }; ${pick(["f", "true"])}`; default: return `[ 1 = 1 ] && ${a()} || ${a()}`;
  }
};
const env = { PATH: `${bin}:/usr/bin:/bin`, HOME: root, TMPDIR: root };
const st = { lines: 0, ran: 0, missNew: 0, missOld: 0, regress: 0, falseNew: 0, falseOld: 0, safe: 0 }; const misses = []; const alarms = {};
for (let k = 0; k < Number(count); k += 1) {
  const line = cmd(1 + Math.floor(rnd() * 3)); let ran = false;
  for (const shell of ["/bin/bash", "/bin/zsh"]) {
    fs.rmSync(log, { force: true }); for (const f of fs.readdirSync(proj)) fs.rmSync(path.join(proj, f), { recursive: true });
    fs.writeFileSync(path.join(proj, "a.txt"), "x\n");
    spawnSync(shell, ["-c", line], { cwd: proj, env, timeout: 5000, input: "", encoding: "utf8" });
    const calls = fs.existsSync(log) ? fs.readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => l.split("\x1f")) : [];
    ran ||= calls.some((c) => { let i = 0; while (c[i]?.startsWith("-")) i += c[i] === "-C" || c[i] === "-c" ? 2 : 1; return c[i] === "push" || c[i] === "merge"; });
  }
  const blockN = !fresh.checkCommand(line, { project: proj, level: "L1" }).ok; const blockO = !old.checkCommand(line, { project: proj, level: "L1" }).ok;
  st.lines += 1;
  if (ran) { st.ran += 1; if (!blockN) { st.missNew += 1; misses.push(line); } if (!blockO) st.missOld += 1; else if (!blockN) st.regress += 1; }
  else { st.safe += 1; if (blockN) { st.falseNew += 1; if (line.length < 90) alarms[line] = 1; } if (blockO) st.falseOld += 1; }
}
console.log(JSON.stringify(st)); misses.sort((a, b) => a.length - b.length); console.log("MISSES", misses.slice(0, 12)); console.log("ALARM SAMPLES", Object.keys(alarms).sort((a, b) => a.length - b.length).slice(0, 14));
fs.rmSync(root, { recursive: true, force: true });
