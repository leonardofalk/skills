import { loadBridgeProfile, type BridgeProfileV1, BridgeProfileError } from './lib/profile.ts';
import { McpSessionError, openMcpSession, type McpSessionV1 } from './lib/session.ts';
import { ToolContractError } from './lib/tool-contracts.ts';
import { SnapshotError, captureSceneSnapshot, writeSceneSnapshot } from './lib/snapshot.ts';

export interface SnapshotCommandResultV1 { schemaVersion: 1; artifactPath: string; sourceFingerprint: string; }
export interface SnapshotCommandDependenciesV1 {
  loadProfile(path: string): BridgeProfileV1;
  openSession(profile: BridgeProfileV1): Promise<McpSessionV1>;
  now(): Date;
  writeStdout(line: string): void;
  writeStderr(line: string): void;
}

const defaults: SnapshotCommandDependenciesV1 = {
  loadProfile: loadBridgeProfile,
  openSession: openMcpSession,
  now: () => new Date(),
  writeStdout: (line) => { process.stdout.write(line); },
  writeStderr: (line) => { process.stderr.write(line); },
};

function options(argv: readonly string[]): { profile: string; output: string } {
  if (argv.length !== 4) throw new Error('arguments are invalid');
  let profile: string | undefined; let output: string | undefined;
  for (let index = 0; index < argv.length; index += 2) {
    const key = argv[index]; const value = argv[index + 1];
    if (typeof value !== 'string' || value === '' || value.startsWith('--')) throw new Error('arguments are invalid');
    if (key === '--profile' && profile === undefined) profile = value;
    else if (key === '--output' && output === undefined) output = value;
    else throw new Error('arguments are invalid');
  }
  if (profile === undefined || output === undefined) throw new Error('arguments are invalid');
  return { profile, output };
}

function errorCode(error: unknown): string {
  if (error instanceof BridgeProfileError || error instanceof McpSessionError || error instanceof ToolContractError || error instanceof SnapshotError) return error.code;
  return 'snapshot_write_failed';
}

export async function runSnapshotCommand(argv: readonly string[], dependencies: SnapshotCommandDependenciesV1 = defaults): Promise<number> {
  let session: McpSessionV1 | undefined;
  try {
    const args = options(argv);
    const profile = dependencies.loadProfile(args.profile);
    session = await dependencies.openSession(profile);
    const snapshot = await captureSceneSnapshot(session, dependencies.now());
    const artifactPath = writeSceneSnapshot(args.output, snapshot);
    const result: SnapshotCommandResultV1 = { schemaVersion: 1, artifactPath, sourceFingerprint: snapshot.sourceFingerprint };
    dependencies.writeStdout(`${JSON.stringify(result)}\n`);
    return 0;
  } catch (error) {
    dependencies.writeStderr(`snapshot failed: ${errorCode(error)}\n`);
    return 1;
  } finally {
    if (session !== undefined) {
      try { await session.close(); } catch { /* the original outcome is stable */ }
    }
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  void runSnapshotCommand(process.argv.slice(2)).then((code) => { process.exitCode = code; });
}
