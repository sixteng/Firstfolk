/** One console statement: a command name, its words, and the raw text after the name. */
export interface Statement {
  name: string;
  args: string[];
  /** Everything after the name, untouched except trimmed. For commands that take JSON. */
  rest: string;
  /** The statement as typed, for history and echo. */
  text: string;
}

/**
 * Split console input into statements. Lines and `;` separate statements;
 * `#` starts a comment when it begins a word. Quotes ("…" or '…') group words
 * and protect `;` and `#`.
 */
export function parseStatements(input: string): Statement[] {
  const out: Statement[] = [];
  let current = '';
  let quote: string | null = null;
  let comment = false;
  const flush = () => {
    const statement = parseStatement(current);
    if (statement) out.push(statement);
    current = '';
  };
  for (let i = 0; i < input.length; i++) {
    const ch = input[i]!;
    if (comment) {
      if (ch === '\n') {
        comment = false;
        flush();
      }
      continue;
    }
    if (quote) {
      if (ch === quote) quote = null;
      current += ch;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
    } else if (ch === '#' && (current.length === 0 || /\s$/.test(current))) {
      comment = true;
    } else if (ch === '\n' || ch === ';') {
      flush();
    } else {
      current += ch;
    }
  }
  if (quote) throw new Error(`Unclosed quote ${quote}`);
  flush();
  return out;
}

function parseStatement(raw: string): Statement | null {
  const text = raw.trim();
  if (text.length === 0) return null;
  const words: string[] = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  for (let m = re.exec(text); m; m = re.exec(text)) words.push(m[1] ?? m[2] ?? m[3]!);
  const name = words.shift()!.toLowerCase();
  const rest = text.slice(text.search(/\s|$/)).trim();
  return { name, args: words, rest, text };
}
