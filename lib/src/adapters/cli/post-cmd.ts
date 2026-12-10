/**
 * Parsing and merging of post-install/post-update commands given on the command line.
 * Commands are launched as plain processes (no shell), so anything that would need a
 * shell is rejected instead of being silently passed through as literal text.
 */

const FORBIDDEN_UNQUOTED = new Set([
  '|',
  '&',
  ';',
  '<',
  '>',
  '(',
  ')',
  '$',
  '`',
  '\\',
  '*',
  '?',
  '{',
  '}',
  '~',
  '!',
]);
const FORBIDDEN_IN_DOUBLE_QUOTES = new Set(['$', '`', '\\']);

function describeChar(ch: string): string {
  return ch === '\n' || ch === '\r' ? 'newline' : `"${ch}"`;
}

type Quote = '' | "'" | '"';

type TokenizerState = {
  args: string[];
  current: string;
  hasToken: boolean;
  quote: Quote;
  firstTokenHasEnv: boolean;
};

function endToken(st: TokenizerState): void {
  if (st.hasToken) {
    st.args.push(st.current);
    st.current = '';
    st.hasToken = false;
  }
}

/** Handle one character while inside a quote. Returns an error reason, if any. */
function consumeQuoted(st: TokenizerState, ch: string, pos: number): string | undefined {
  if (ch === st.quote) {
    st.quote = '';
  } else if (st.quote === '"' && FORBIDDEN_IN_DOUBLE_QUOTES.has(ch)) {
    return `unsupported shell character ${describeChar(ch)} inside double quotes at position ${pos}`;
  } else {
    st.current += ch;
  }
  return;
}

/** Handle one character outside quotes. Returns an error reason, if any. */
function consumeUnquoted(st: TokenizerState, ch: string, pos: number): string | undefined {
  if (ch === "'" || ch === '"') {
    st.quote = ch;
    st.hasToken = true;
  } else if (ch === '\n' || ch === '\r' || FORBIDDEN_UNQUOTED.has(ch)) {
    return `unsupported shell character ${describeChar(ch)} at position ${pos}`;
  } else if (/\s/.test(ch)) {
    endToken(st);
  } else {
    if (ch === '=' && st.args.length === 0) st.firstTokenHasEnv = true;
    st.current += ch;
    st.hasToken = true;
  }
  return;
}

/**
 * Split a command string into an argv array.
 * Supports whitespace separation and 'single' / "double" quoting (adjacent quoted parts
 * join into one argument). Rejects shell syntax: operators, expansions, globs, escapes,
 * environment assignments and unterminated quotes.
 * @param input Raw value of the flag.
 * @param flag Flag name, used in error messages.
 */
export function parsePostCmd(input: string, flag: string): string[] {
  const fail = (reason: string): never => {
    throw new Error(
      `Invalid ${flag} value ${JSON.stringify(input)}: ${reason}. ` +
        `Commands run without a shell: use space separated arguments, quote a literal ` +
        `special character (e.g. 'a*b'), or call a script file.`,
    );
  };

  const st: TokenizerState = {
    args: [],
    current: '',
    hasToken: false,
    quote: '',
    firstTokenHasEnv: false,
  };
  for (const [i, ch] of [...input].entries()) {
    const error = st.quote ? consumeQuoted(st, ch, i + 1) : consumeUnquoted(st, ch, i + 1);
    if (error) fail(error);
  }

  if (st.quote) fail(`unterminated ${st.quote === "'" ? 'single' : 'double'} quote`);
  endToken(st);

  if (st.args.length === 0) fail('empty command');
  if (st.args[0] === '') fail('the executable must not be empty');
  if (st.firstTokenHasEnv) fail('environment variable assignments before the command need a shell');
  return st.args;
}
