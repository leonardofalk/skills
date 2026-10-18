import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve, relative } from 'node:path';
import { randomUUID } from 'node:crypto';
import { canonical, hash, issueKey, parseProfile, parseRun, requireThat, text, type Profile, type Run } from './contracts.ts';

export class Store {
  readonly root: string;
  constructor(root: string) { this.root = realpathSync(root); }

  path(name: string): string {
    requireThat(!isAbsolute(name) && !name.includes('\\') && !name.split('/').includes('..'), 'path must stay in project');
    const target = resolve(this.root, name);
    requireThat(relative(this.root, target) !== '', 'path must name a file or directory');
    let part = this.root;
    for (const piece of name.split('/').filter(Boolean)) {
      part = join(part, piece);
      requireThat(!lstatSync(part, { throwIfNoEntry: false })?.isSymbolicLink(), `symlink not allowed: ${name}`);
    }
    return target;
  }

  read(name: string): string { return readFileSync(this.path(name), 'utf8'); }
  json(name: string): any { return JSON.parse(this.read(name)); }
  profile(): Profile { return parseProfile(this.json('.sdlc/config.json')); }
  run(issue: string): Run { return parseRun(this.json(`.sdlc/local/runs/${issueKey(issue)}.json`)); }

  write(name: string, value: unknown): void {
    const path = this.path(name);
    mkdirSync(dirname(path), { recursive: true });
    const temp = `${path}.${randomUUID()}.tmp`;
    try {
      writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
      renameSync(temp, path);
    } finally { rmSync(temp, { force: true }); }
  }

  locked<T>(name: string, operation: () => T): T {
    requireThat(/^[A-Za-z0-9_-]+$/.test(name), 'invalid lock name');
    const lock = this.path(`.sdlc/local/locks/${name}`);
    mkdirSync(dirname(lock), { recursive: true });
    try { mkdirSync(lock); } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new Error(`sdlc: another process holds ${name}; do not run simultaneous writers`);
      throw error;
    }
    try { return operation(); } finally { rmSync(lock, { recursive: true }); }
  }

  configure(input: unknown, expectedHash?: string): Profile {
    const profile = parseProfile(input);
    return this.locked('profile', () => {
      const path = this.path('.sdlc/config.json');
      if (existsSync(path)) requireThat(hash(canonical(this.profile())) === expectedHash, 'profile exists or changed; supply its current hash to update');
      this.write('.sdlc/config.json', profile);
      const ignorePath = this.path('.gitignore');
      const ignore = existsSync(ignorePath) ? readFileSync(ignorePath, 'utf8') : '';
      if (!ignore.split(/\r?\n/).includes('/.sdlc/local/')) writeFileSync(ignorePath, `${ignore}${ignore && !ignore.endsWith('\n') ? '\n' : ''}/.sdlc/local/\n`);
      return profile;
    });
  }

  create(run: Run, owner: string): { run: Run; lease: string } {
    issueKey(run.issue); text(owner, 'owner');
    return this.locked(run.issue, () => {
      requireThat(!existsSync(this.path(`.sdlc/local/runs/${run.issue}.json`)), 'run exists; use resume, not start');
      const lease = this.acquireUnlocked(run.issue, owner);
      this.write(`.sdlc/local/runs/${run.issue}.json`, run);
      return { run, lease };
    });
  }

  private acquireUnlocked(issue: string, owner: string): string {
    const name = `.sdlc/local/leases/${issue}.json`;
    requireThat(!existsSync(this.path(name)), 'demand has an active writer; release or coordinate a handoff first');
    const token = randomUUID();
    this.write(name, { owner: text(owner), token });
    return token;
  }

  claim(issue: string, owner: string): { run: Run; lease: string } {
    issueKey(issue);
    return this.locked(issue, () => ({ run: this.run(issue), lease: this.acquireUnlocked(issue, owner) }));
  }

  restart(next: Run, revision: number, owner: string): { run: Run; lease: string } {
    return this.locked(issueKey(next.issue), () => {
      const previous = this.run(next.issue);
      requireThat(previous.revision === revision, 'run changed before starting the next activity');
      requireThat(previous.phase === 'completed' || (previous.phase === 'ready' && next.mode === 'learn'), 'finish or resume the previous activity first');
      const lease = this.acquireUnlocked(next.issue, owner);
      this.write(`.sdlc/local/archive/${next.issue}/${randomUUID()}.json`, previous);
      next.revision = revision + 1;
      this.write(`.sdlc/local/runs/${next.issue}.json`, next);
      return { run: next, lease };
    });
  }

  release(issue: string, token: string): void {
    issueKey(issue);
    this.locked(issue, () => {
      this.checkLease(issue, token);
      rmSync(this.path(`.sdlc/local/leases/${issue}.json`));
    });
  }

  private checkLease(issue: string, token: string): void {
    requireThat(this.json(`.sdlc/local/leases/${issue}.json`).token === text(token, 'lease'), 'writer lease does not match');
  }

  update(issue: string, revision: number, token: string, change: (run: Run) => Run): Run {
    issueKey(issue);
    return this.locked(issue, () => {
      this.checkLease(issue, token);
      const current = this.run(issue);
      requireThat(current.revision === revision, 'run changed; reread before writing');
      const next = change(structuredClone(current));
      requireThat(next.issue === current.issue && next.mode === current.mode && next.revision > current.revision, 'invalid run update');
      this.write(`.sdlc/local/runs/${issue}.json`, next);
      return next;
    });
  }
}
