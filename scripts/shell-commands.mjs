// Split one flat shell line into its simple commands, so a guard can tell a
// command from text that only names one. It evaluates nothing. It accepts only
// syntax that bash and zsh read in the same way: words, quotes, `${name}`,
// comments, plain redirects, here-documents and the operators && || | ; & and
// newline. It throws on everything else, such as groups, functions, `case`,
// other `${...}` forms, backticks and substitutions; the caller must then treat the whole
// line as code. The one substitution it accepts is "$(cat <<'EOF' ... EOF)",
// the usual form of a commit message.

// Git options that take the next word as their value.
export const GIT_VALUE_OPTIONS = ["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--config-env", "--super-prefix", "--attr-source"];

const REDIRECT = /(?:&>>?|<<<|<<-?|<&|>&|>>?|<)(?![<>|&!(])/y;
const VARIABLE = /\$(?:(?!_\b)\w+(?![\w[])|\{(?!_\})\w+\}(?!\[)|[?#@*](?!\[)|(?=[\s"|)/\\.,]|$))/y;
const DELIMITER = /^(?:([\w.-]+)|\\([\w.-]+)|'([\w.-]+)'|"([\w.-]+)")$/;
const MESSAGE = /\$\(cat <<(-?)[ \t]*(\w+|'\w+'|"\w+")[ \t]*\n/y;

// Each command: { words, bodies, writes, raw, pipeline, pipeIn, pipeOut, redirected }.
// `raw` is the source with its quotes, `bodies` holds here-document and
// here-string text, and commands that share a pipe have one `pipeline` number.
export function splitShell(text) {
  const src = String(text);
  const commands = [];
  const heredocs = [];
  let i = 0;
  let start = 0;
  let command = null;
  let word = null;
  let wordStart = 0;
  let quoted = false;
  let redirect = "";
  let pipeline = 0;
  let piped = false;

  const refuse = (what) => { throw new Error(`cannot split ${what}`); };
  const take = (pattern) => {
    pattern.lastIndex = i;
    const match = pattern.exec(src);
    if (match) i += match[0].length;
    return match;
  };
  const current = () => {
    if (!command) {
      if (!piped) pipeline += 1;
      command = { words: [], bodies: [], writes: [], pipeline, pipeIn: piped, pipeOut: false, redirected: false };
      piped = false;
    }
    return command;
  };
  const add = (value) => {
    if (word === null) wordStart = i;
    word = (word ?? "") + value;
  };
  const variable = () => take(VARIABLE)?.[0] ?? refuse("this expansion");

  // Read here-document lines from `i` up to the delimiter.
  const heredocBody = (source, stripTabs) => {
    const [, plain, ...others] = DELIMITER.exec(source) ?? refuse("this here-document delimiter");
    const delimiter = plain ?? others.find((value) => value !== undefined);
    const lines = [];
    while (i < src.length) {
      const newline = src.indexOf("\n", i);
      const end = newline < 0 ? src.length : newline;
      const line = stripTabs ? src.slice(i, end).replace(/^\t+/, "") : src.slice(i, end);
      i = end + 1;
      if (line !== delimiter) { lines.push(line); continue; }
      const body = lines.join("\n");
      if (plain && /[`$\\]/.test(body)) refuse("an expansion in a here-document");
      return body;
    }
    return refuse("an unclosed here-document");
  };

  const message = () => {
    const [, dash, delimiter] = take(MESSAGE) ?? refuse("a substitution");
    const body = heredocBody(delimiter, dash === "-");
    if (!take(/[ \t\n]*\)/y)) refuse("a substitution");
    // bash 3.2 ends the substitution at the first `)` that has no partner, and
    // reads the rest of the body as a part of the line.
    let rest = body;
    for (let depth = 0; depth < 8; depth += 1) rest = rest.replace(/\([^()'"`$\\]*\)/g, "");
    const close = rest.indexOf(")");
    if (close >= 0 && /["`$]/.test(rest.slice(close))) refuse("a message with an open parenthesis");
    return body;
  };

  const doubleQuoted = () => {
    const parts = [];
    i += 1;
    while (src[i] !== '"') {
      if (i >= src.length) refuse("an unclosed double quote");
      if (src[i] === "\\") {
        if (src[i + 1] !== "\n") parts.push(src[i + 1] ?? "");
        i += 2;
      } else if (src[i] === "`") refuse("a backtick");
      else if (src.startsWith("$(", i)) parts.push(message());
      else if (src[i] === "$") parts.push(variable());
      else parts.push(src[i++]);
    }
    i += 1;
    return parts.join("");
  };

  const endWord = () => {
    if (word === null) return;
    const target = current();
    if (redirect.startsWith("<<") && redirect !== "<<<") heredocs.push({ target, source: src.slice(wordStart, i), stripTabs: redirect === "<<-", at: i });
    else if (redirect === "<<<") target.bodies.push(word);
    else if (redirect.includes(">")) {
      if (redirect !== ">&" || !/^(?:\d+|-)$/.test(word)) target.writes.push(word);
    } else if (!redirect) {
      if (!quoted && /^[{}]$/.test(word)) refuse("a group");
      target.words.push(word);
    }
    word = null;
    quoted = false;
    redirect = "";
  };
  const endCommand = () => {
    endWord();
    if (redirect) refuse("a redirect without a target");
    if (!command) return;
    command.raw = src.slice(start, i);
    commands.push(command);
    command = null;
  };

  while (i < src.length) {
    const ch = src[i];
    const next = src[i + 1];
    if (!command && word === null) start = i;
    if (ch === "\\") {
      if (next !== "\n") { add(next ?? ""); quoted = true; }
      i += 2;
    } else if (ch === "'") {
      const end = src.indexOf("'", i + 1);
      if (end < 0) refuse("an unclosed single quote");
      add(src.slice(i + 1, end));
      quoted = true;
      i = end + 1;
    } else if (ch === '"') {
      add("");
      quoted = true;
      word += doubleQuoted();
    } else if (ch === "$") {
      if (next === '"') refuse("a translated string");
      add("");
      word += variable();
    } else if (ch === " " || ch === "\t") {
      endWord();
      i += 1;
    } else if (ch === "\n") {
      endCommand();
      if (heredocs.length && src.slice(heredocs[0].at, i).includes("\n")) refuse("a line break before a here-document");
      i += 1;
      for (const { target, source, stripTabs } of heredocs.splice(0)) target.bodies.push(heredocBody(source, stripTabs));
    } else if (ch === "#" && word === null) {
      endCommand();
      while (i < src.length && src[i] !== "\n") i += 1;
    } else if (ch === "<" || ch === ">" || (ch === "&" && next === ">")) {
      if (word !== null && !quoted && /^\d+$/.test(word)) word = null;
      else endWord();
      if (redirect) refuse("a redirect without a target");
      redirect = take(REDIRECT)?.[0] ?? refuse("this redirect");
      current().redirected = true;
    } else if (ch === ";" || ch === "&" || ch === "|") {
      const operator = take(/(?:&&|\|\||\|&|[;&|])(?![;&|!])/y)?.[0] ?? refuse("this operator");
      i -= operator.length;
      endCommand();
      i += operator.length;
      piped = operator === "|" || operator === "|&";
      if (piped && commands.length) commands.at(-1).pipeOut = true;
    } else if (/[`()\s]/.test(ch)) refuse(JSON.stringify(ch));
    else {
      add(ch);
      i += 1;
    }
  }
  endCommand();
  if (heredocs.length) refuse("an unclosed here-document");
  return commands;
}
