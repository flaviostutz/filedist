import { parsePostCmd } from './post-cmd';

describe('parsePostCmd', () => {
  it('splits a simple command on whitespace (acceptance)', () => {
    expect(parsePostCmd('cat myfile.txt', '--post-cmd')).toEqual(['cat', 'myfile.txt']);
  });

  it('collapses repeated spaces and tabs', () => {
    expect(parsePostCmd('  node \t a.js   --x  ', '--post-cmd')).toEqual(['node', 'a.js', '--x']);
  });

  it('keeps quoted arguments with spaces as one argument (happy flow)', () => {
    expect(parsePostCmd(`grep -q 'hello world' "my file.md"`, '--post-cmd')).toEqual([
      'grep',
      '-q',
      'hello world',
      'my file.md',
    ]);
  });

  it('joins adjacent quoted parts into one argument (edge case)', () => {
    expect(parsePostCmd(`echo a'b c'd"e f"`, '--post-cmd')).toEqual(['echo', 'ab cde f']);
  });

  it('accepts an empty quoted argument (edge case)', () => {
    expect(parsePostCmd(`echo ''`, '--post-cmd')).toEqual(['echo', '']);
  });

  it('accepts shell characters inside single quotes as literals (edge case)', () => {
    expect(parsePostCmd(`echo 'a*b && $HOME | x'`, '--post-cmd')).toEqual([
      'echo',
      'a*b && $HOME | x',
    ]);
  });

  it('accepts parentheses and quotes inside double quotes (edge case)', () => {
    expect(parsePostCmd(`node -e "process.exit(3)"`, '--post-cmd')).toEqual([
      'node',
      '-e',
      'process.exit(3)',
    ]);
  });

  it.each([
    ['a && b', '&'],
    ['a | b', '|'],
    ['a; b', ';'],
    ['a > out.txt', '>'],
    ['a < in.txt', '<'],
    ['echo $(date)', '$'],
    ['echo `date`', '`'],
    ['ls *.md', '*'],
    ['ls a?.md', '?'],
    ['echo {a,b}', '{'],
    ['cat ~/x', '~'],
    ['echo hi!', '!'],
    ['echo a\\ b', '\\'],
    ['(cd x)', '('],
  ])('rejects unquoted shell syntax %j (adversarial/invalid)', (input, char) => {
    expect(() => parsePostCmd(input, '--post-cmd')).toThrow(
      `unsupported shell character "${char}"`,
    );
  });

  it('rejects expansions inside double quotes (adversarial/invalid)', () => {
    expect(() => parsePostCmd('echo "$HOME"', '--post-cmd')).toThrow('inside double quotes');
    expect(() => parsePostCmd('echo "a`b`"', '--post-cmd')).toThrow('inside double quotes');
    expect(() => parsePostCmd('echo "a\\b"', '--post-cmd')).toThrow('inside double quotes');
  });

  it('rejects newlines (adversarial/invalid)', () => {
    expect(() => parsePostCmd('echo a\necho b', '--post-cmd')).toThrow('newline');
  });

  it('reports the position of the offending character', () => {
    expect(() => parsePostCmd('make test && make lint', '--post-cmd')).toThrow('at position 11');
  });

  it('rejects an unterminated quote (adversarial/invalid)', () => {
    expect(() => parsePostCmd(`echo 'abc`, '--post-cmd')).toThrow('unterminated single quote');
    expect(() => parsePostCmd('echo "abc', '--post-cmd')).toThrow('unterminated double quote');
  });

  it('rejects an empty command (adversarial/invalid)', () => {
    expect(() => parsePostCmd('', '--post-cmd')).toThrow('empty command');
    expect(() => parsePostCmd('   ', '--post-cmd')).toThrow('empty command');
  });

  it('rejects an empty executable (adversarial/invalid)', () => {
    expect(() => parsePostCmd(`'' arg`, '--post-cmd')).toThrow('executable must not be empty');
  });

  it('rejects environment assignments before the command (adversarial/invalid)', () => {
    expect(() => parsePostCmd('FOO=1 node a.js', '--post-cmd')).toThrow(
      'environment variable assignments',
    );
  });

  it('allows = in later arguments', () => {
    expect(parsePostCmd('node a.js --x=1', '--post-cmd')).toEqual(['node', 'a.js', '--x=1']);
  });

  it('names the flag in the error', () => {
    expect(() => parsePostCmd('a | b', '--post-update-cmd')).toThrow('--post-update-cmd');
  });
});
