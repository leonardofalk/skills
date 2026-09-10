import { pathToFileURL } from 'node:url';

import {
  BridgeProfileError,
  loadBridgeProfile,
  type BridgeProfileV1,
} from './lib/profile.ts';
import {
  McpSessionError,
  openMcpSession,
  type McpSessionV1,
} from './lib/session.ts';
import {
  DOCTOR_REQUIRED_TOOLS,
  readToolPayload,
  requireTools,
} from './lib/tool-contracts.ts';

export type DoctorErrorCode =
  | 'profile_invalid'
  | 'bridge_start_failed'
  | 'initialize_failed'
  | 'required_tool_missing'
  | 'scene_read_failed'
  | 'timeout';

export type DoctorReportV1 =
  | {
      schemaVersion: 1;
      status: 'ok';
      code: 'ok';
      server: { name: string; version?: string };
      sceneRead: true;
    }
  | {
      schemaVersion: 1;
      status: 'error';
      code: DoctorErrorCode;
    };

export interface DoctorDependenciesV1 {
  loadProfile?: (path: string) => BridgeProfileV1;
  openSession?: (profile: BridgeProfileV1) => Promise<McpSessionV1>;
}

function errorReport(code: DoctorErrorCode): DoctorReportV1 {
  return { schemaVersion: 1, status: 'error', code };
}

function isTimeout(error: unknown): boolean {
  return error instanceof McpSessionError && error.code === 'timeout';
}

function isScenePayload(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export async function runDoctor(
  profilePath: string | undefined,
  dependencies: DoctorDependenciesV1 = {},
): Promise<DoctorReportV1> {
  if (typeof profilePath !== 'string' || profilePath.length === 0) {
    return errorReport('profile_invalid');
  }

  const loadProfile = dependencies.loadProfile ?? loadBridgeProfile;
  const openSession = dependencies.openSession ?? openMcpSession;
  let profile: BridgeProfileV1;

  try {
    profile = loadProfile(profilePath);
  } catch (error) {
    if (error instanceof BridgeProfileError) return errorReport('profile_invalid');
    return errorReport('profile_invalid');
  }

  let session: McpSessionV1;
  try {
    session = await openSession(profile);
  } catch (error) {
    if (isTimeout(error)) return errorReport('timeout');
    return errorReport('bridge_start_failed');
  }

  try {
    let initialized;
    try {
      initialized = await session.initialize();
    } catch (error) {
      return errorReport(isTimeout(error) ? 'timeout' : 'initialize_failed');
    }

    try {
      const tools = await session.listTools();
      requireTools(tools, DOCTOR_REQUIRED_TOOLS);
    } catch (error) {
      return errorReport(isTimeout(error) ? 'timeout' : 'required_tool_missing');
    }

    try {
      const result = await session.callTool('get_objects_summary');
      if (!isScenePayload(readToolPayload(result))) {
        return errorReport('scene_read_failed');
      }
    } catch (error) {
      return errorReport(isTimeout(error) ? 'timeout' : 'scene_read_failed');
    }

    return {
      schemaVersion: 1,
      status: 'ok',
      code: 'ok',
      server: {
        name: initialized.serverInfo.name,
        ...(initialized.serverInfo.version === undefined
          ? {}
          : { version: initialized.serverInfo.version }),
      },
      sceneRead: true,
    };
  } finally {
    try {
      await session.close();
    } catch {
      // A report is already complete; cleanup must not change it.
    }
  }
}

function parseProfileArgument(args: readonly string[]): string | undefined {
  return args.length === 2 && args[0] === '--profile' && args[1] !== ''
    ? args[1]
    : undefined;
}

async function main(): Promise<void> {
  const report = await runDoctor(parseProfileArgument(process.argv.slice(2)));
  process.stdout.write(`${JSON.stringify(report)}\n`);
  process.exitCode = report.status === 'ok' ? 0 : 1;
}

if (
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  void main().catch(() => {
    const report = errorReport('initialize_failed');
    process.stdout.write(`${JSON.stringify(report)}\n`);
    process.exitCode = 1;
  });
}
