import { readFileSync, statSync, readdirSync, existsSync } from 'node:fs';
import type { Dirent, Stats } from 'node:fs';
import { join, matchesGlob } from 'node:path';
import { createHash } from 'node:crypto';
import type { KnowledgeConfig } from './config.ts';
import { extractFrontmatter } from './frontmatter.ts';
import { loadPlanDir, PlanValidationError } from './plan.ts';
import { chunkText } from './chunk.ts';
import { specsDir } from './paths.ts';
import {
  type Store, getFile, upsertFile, deleteFile, listFilePaths, replaceChunks,
  upsertEntity, deletePlanAndTasks, replaceRelationsFrom, setMeta,
  fileEntityId, planEntityId, taskEntityId,
} from './store.ts';

const MAX_FILE_BYTES = 1_000_000;
const SPECS_PREFIX = '.newton/specs/'; // relative, posix, trailing slash — indexer-local; paths.ts builds absolute paths only

export interface ReindexSummary {
  scanned: number;
  added: number;
  updated: number;
  unchanged: number;
  removed: number;
  skipped: Array<{ path: string; reason: string }>;
}

function isBinary(buf: Buffer): boolean {
  return buf.includes(0);
}

function hashOf(content: string): string {
  return createHash('sha256').update(content).digest('hex');
}

function walkFiles(root: string): string[] {
  const out: string[] = [];
  const stack: string[] = [root];
  while (stack.length > 0) {
    const dir = stack.pop() as string;
    let entries: Dirent[];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.isDirectory()) {
        stack.push(join(dir, entry.name));
      } else if (entry.isFile()) {
        out.push(join(dir, entry.name));
      }
    }
  }
  return out;
}

function toPosixRelative(root: string, fullPath: string): string {
  return fullPath.slice(root.length + 1).split('\\').join('/');
}

function specPlanDirName(relPath: string): string | null {
  if (!relPath.startsWith(SPECS_PREFIX)) return null;
  const rest = relPath.slice(SPECS_PREFIX.length);
  const slash = rest.indexOf('/');
  if (slash === -1 || !rest.endsWith('.md')) return null;
  return rest.slice(0, slash);
}

function isIncluded(relPath: string, knowledge: KnowledgeConfig): boolean {
  const included = knowledge.include.some((p) => matchesGlob(relPath, p));
  const excluded = knowledge.exclude.some((p) => matchesGlob(relPath, p));
  return included && !excluded;
}

function candidatePaths(projectRoot: string, knowledge: KnowledgeConfig, onlyPaths: string[]): string[] {
  if (onlyPaths.length > 0) return Array.from(new Set(onlyPaths));
  const all: string[] = [];
  for (const full of walkFiles(projectRoot)) {
    const relPath = toPosixRelative(projectRoot, full);
    // Decision 11: .newton/specs/** is always a candidate; only paths
    // outside it obey include/exclude.
    if (relPath.startsWith(SPECS_PREFIX) || isIncluded(relPath, knowledge)) {
      all.push(relPath);
    }
  }
  return Array.from(new Set(all));
}

function reprocessPlanDir(
  store: Store,
  projectRoot: string,
  dirName: string,
  knowledge: KnowledgeConfig,
  summary: ReindexSummary,
): void {
  const absDir = join(specsDir(projectRoot), dirName);
  const relPrefix = `${SPECS_PREFIX}${dirName}/`;
  if (!existsSync(absDir)) {
    summary.skipped.push({
      path: `${SPECS_PREFIX}${dirName}`,
      reason: 'plan directory removed; its plan/task graph entities were not automatically cleaned up (known v1 limitation)',
    });
    return;
  }
  try {
    const plan = loadPlanDir(absDir);
    const slug = plan.overview.plan;
    deletePlanAndTasks(store, slug);

    const overviewPath = `${relPrefix}${plan.overviewFile}`;
    const overviewBody = extractFrontmatter(plan.overviewContent).body;
    upsertEntity(store, { id: planEntityId(slug), kind: 'plan', label: slug, path: overviewPath });
    replaceChunks(
      store,
      overviewPath,
      chunkText(overviewBody, knowledge.chunk_lines, knowledge.chunk_overlap).map((c) => ({
        entityId: planEntityId(slug), path: overviewPath, startLine: c.startLine, endLine: c.endLine, content: c.text,
      })),
    );

    const taskIds: string[] = [];
    for (const t of plan.tasks) {
      const id = taskEntityId(slug, t.frontmatter.task);
      const taskPath = `${relPrefix}${t.file}`;
      taskIds.push(id);
      upsertEntity(store, { id, kind: 'task', label: t.frontmatter.slug, path: taskPath });
      replaceChunks(
        store,
        taskPath,
        chunkText(t.body, knowledge.chunk_lines, knowledge.chunk_overlap).map((c) => ({
          entityId: id, path: taskPath, startLine: c.startLine, endLine: c.endLine, content: c.text,
        })),
      );
      replaceRelationsFrom(store, id, 'requires', t.frontmatter.requires.map((n) => taskEntityId(slug, n)));
      replaceRelationsFrom(store, id, 'touches', t.frontmatter.files.map((f) => fileEntityId(f)));
    }
    replaceRelationsFrom(store, planEntityId(slug), 'has_task', taskIds);
  } catch (e) {
    const reason = e instanceof PlanValidationError ? e.issues.join('; ') : (e as Error).message;
    summary.skipped.push({ path: `${SPECS_PREFIX}${dirName}`, reason: `spec parse failed, indexed as plain text: ${reason}` });
    for (const name of readdirSync(absDir).filter((n) => n.endsWith('.md'))) {
      const relPath = `${relPrefix}${name}`;
      const content = readFileSync(join(absDir, name), 'utf8');
      replaceChunks(
        store,
        relPath,
        chunkText(content, knowledge.chunk_lines, knowledge.chunk_overlap).map((c) => ({
          entityId: fileEntityId(relPath), path: relPath, startLine: c.startLine, endLine: c.endLine, content: c.text,
        })),
      );
      upsertEntity(store, { id: fileEntityId(relPath), kind: 'file', label: relPath, path: relPath });
    }
  }
}

export function reindex(
  store: Store,
  projectRoot: string,
  knowledge: KnowledgeConfig,
  onlyPaths: string[] = [],
): ReindexSummary {
  const summary: ReindexSummary = { scanned: 0, added: 0, updated: 0, unchanged: 0, removed: 0, skipped: [] };
  const seen = new Set<string>();
  const dirtyPlanDirs = new Set<string>();
  const targeted = onlyPaths.length > 0;

  for (const relPath of candidatePaths(projectRoot, knowledge, onlyPaths)) {
    const fullPath = join(projectRoot, relPath);
    let stat: Stats;
    try {
      stat = statSync(fullPath);
    } catch {
      if (getFile(store, relPath) !== undefined) {
        const planDir = specPlanDirName(relPath);
        if (planDir !== null) dirtyPlanDirs.add(planDir);
        deleteFile(store, relPath);
        summary.removed += 1;
      }
      continue;
    }
    seen.add(relPath);
    summary.scanned += 1;
    const existing = getFile(store, relPath);
    if (existing !== undefined && existing.mtimeMs === stat.mtimeMs) {
      summary.unchanged += 1;
      continue;
    }

    const buf = readFileSync(fullPath);
    if (buf.length > MAX_FILE_BYTES) {
      summary.skipped.push({ path: relPath, reason: `file exceeds ${MAX_FILE_BYTES}-byte limit` });
      continue;
    }
    if (isBinary(buf)) {
      summary.skipped.push({ path: relPath, reason: 'binary file' });
      continue;
    }
    const content = buf.toString('utf8');
    const hash = hashOf(content);
    const planDir = specPlanDirName(relPath);
    const kind = planDir !== null ? 'spec' : 'source';

    if (existing !== undefined && existing.hash === hash) {
      upsertFile(store, { path: relPath, mtimeMs: stat.mtimeMs, hash, kind });
      summary.unchanged += 1;
      continue;
    }

    upsertFile(store, { path: relPath, mtimeMs: stat.mtimeMs, hash, kind });
    if (existing === undefined) summary.added += 1; else summary.updated += 1;

    if (kind === 'source') {
      replaceChunks(
        store,
        relPath,
        chunkText(content, knowledge.chunk_lines, knowledge.chunk_overlap).map((c) => ({
          entityId: fileEntityId(relPath), path: relPath, startLine: c.startLine, endLine: c.endLine, content: c.text,
        })),
      );
      upsertEntity(store, { id: fileEntityId(relPath), kind: 'file', label: relPath, path: relPath });
    } else {
      dirtyPlanDirs.add(planDir as string);
    }
  }

  if (!targeted) {
    for (const path of listFilePaths(store)) {
      if (seen.has(path)) continue;
      const planDir = specPlanDirName(path);
      if (planDir !== null) dirtyPlanDirs.add(planDir);
      deleteFile(store, path);
      summary.removed += 1;
    }
  }

  for (const dirName of dirtyPlanDirs) {
    reprocessPlanDir(store, projectRoot, dirName, knowledge, summary);
  }

  setMeta(store, 'last_indexed_at', new Date().toISOString());
  return summary;
}
