#!/usr/bin/env bash
# Link every skill in this repo into each harness skill folder.
# Usage:
#   scripts/link-skills.sh            link into the default targets
#   scripts/link-skills.sh DIR ...    link into the given directories
#   scripts/link-skills.sh --unlink   remove links that point into this repo
set -euo pipefail

case "$(uname -s 2>/dev/null || true)" in
  MSYS*|MINGW*|CYGWIN*)
    printf 'note: Windows shell detected. ln -s may copy folders instead of linking.\n' >&2
    printf 'note: fallback: copilot skill add <clone>/skills, or mklink /J junctions per skill.\n' >&2
    ;;
esac

repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
src="$repo/skills"
targets=("$HOME/.claude/skills" "$HOME/.agents/skills")

unlink=0
if [ "${1:-}" = "--unlink" ]; then unlink=1; shift; fi
if [ "$#" -gt 0 ]; then targets=("$@"); fi

link_skill() {
  local target="$1" name="$2" link="$1/$2"
  if [ "$unlink" -eq 1 ]; then
    if [ -L "$link" ]; then
      rm "$link"
      printf 'unlinked %s\n' "$link"
    fi
    return
  fi
  if [ -e "$link" ] && [ ! -L "$link" ]; then
    printf 'skip %s: a real folder is there, move it away first\n' "$link" >&2
    return 1
  fi
  ln -sfn "$src/$name" "$link"
  printf 'linked %s -> %s\n' "$link" "$src/$name"
}

status=0
for target in "${targets[@]}"; do
  [ "$unlink" -eq 1 ] || mkdir -p "$target"
  for dir in "$src"/*/; do
    name="$(basename "$dir")"
    case "$name" in _*) continue ;; esac
    [ -f "$dir/SKILL.md" ] || continue
    link_skill "$target" "$name" || status=1
  done
done
exit "$status"
