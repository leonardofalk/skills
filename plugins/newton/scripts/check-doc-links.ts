import { checkDocLinks } from './lib/doc-links.ts';

const USAGE = 'usage: check-doc-links.ts [file] [--root <project-root>]\n';

export function main(argv: string[]): number {
  let root = process.cwd();
  const positional: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--root') {
      const value = argv[i + 1];
      if (value === undefined) {
        process.stderr.write(USAGE);
        return 2;
      }
      root = value;
      i += 1;
    } else {
      positional.push(argv[i]);
    }
  }
  const [file, ...extra] = positional;
  if (extra.length > 0) {
    process.stderr.write(USAGE);
    return 2;
  }
  const target = file ?? 'README.md';
  const findings = checkDocLinks(target, root);
  for (const f of findings) process.stdout.write(`error: ${f.file}: ${f.message}\n`);
  if (findings.length > 0) {
    process.stderr.write(`doc links: ${findings.length} broken reference(s)\n`);
    return 1;
  }
  process.stdout.write('doc links: OK\n');
  return 0;
}

if (import.meta.main) process.exit(main(process.argv.slice(2)));
