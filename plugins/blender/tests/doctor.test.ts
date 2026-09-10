import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawn } from 'node:child_process';
import { test } from 'node:test';

import {
  BridgeProfileError,
  type BridgeProfileV1,
} from '../scripts/lib/profile.ts';
import { McpSessionError, type McpSessionV1 } from '../scripts/lib/session.ts';
import {
  runDoctor,
  type DoctorDependenciesV1,
  type DoctorReportV1,
} from '../scripts/doctor.ts';

const FAKE_SECRET = 'DOCTOR_TEST_SECRET_MUST_NOT_LEAK';
const PROFILE_PATH = '/tmp/doctor-test-profile-must-not-leak.json';

const profile: BridgeProfileV1 = {
  schemaVersion: 1,
  command: process.execPath,
  args: [],
  env: {},
  startupTimeoutMs: 1_000,
  toolTimeoutMs: 1_000,
};

const requiredTool = {
  name: 'get_objects_summary',
  description: 'Return the active Blender scene summary.',
  inputSchema: { type: 'object', properties: {} },
};

type FakeOptions = {
  initialize?: () => Promise<unknown>;
  listTools?: () => Promise<unknown>;
  callTool?: (name: string, args: unknown) => Promise<unknown>;
  close?: () => Promise<void>;
};

function fakeSession(options: FakeOptions = {}) {
  const calls: Array<
    | 'initialize'
    | 'listTools'
    | { method: 'callTool'; name: string; args: unknown }
  > = [];
  let closeCalls = 0;

  const session = {
    async initialize() {
      calls.push('initialize');
      return options.initialize?.() ?? {
        serverInfo: { name: 'Fake Blender Bridge', version: '1.2.3' },
      };
    },
    async listTools() {
      calls.push('listTools');
      return options.listTools?.() ?? [requiredTool];
    },
    async callTool(name: string, args: unknown) {
      calls.push({ method: 'callTool', name, args });
      return options.callTool?.(name, args) ?? {
        structuredContent: { scene: 'Not exposed in the report' },
        content: [
          {
            type: 'text',
            text: '{"scene":"Not exposed in the report"}',
          },
        ],
      };
    },
    async close() {
      closeCalls += 1;
      await options.close?.();
    },
  } as unknown as McpSessionV1;

  return {
    calls,
    get closeCalls() {
      return closeCalls;
    },
    session,
  };
}

function dependenciesFor(
  session: McpSessionV1,
  overrides: Partial<DoctorDependenciesV1> = {},
): DoctorDependenciesV1 {
  return {
    loadProfile: () => profile,
    openSession: async () => session,
    ...overrides,
  };
}

function sessionError(code: string, message = FAKE_SECRET): Error {
  const error = Object.create(McpSessionError.prototype) as Error & {
    code: string;
  };
  error.code = code;
  error.message = message;
  return error;
}

function profileError(message = FAKE_SECRET): Error {
  const error = Object.create(BridgeProfileError.prototype) as Error;
  error.message = message;
  return error;
}

function assertErrorReport(
  report: DoctorReportV1,
  code: Exclude<DoctorReportV1, { status: 'ok' }>['code'],
) {
  assert.deepEqual(report, { schemaVersion: 1, status: 'error', code });
  assert.doesNotMatch(JSON.stringify(report), new RegExp(FAKE_SECRET));
  assert.doesNotMatch(JSON.stringify(report), new RegExp(PROFILE_PATH));
}

test('runDoctor proves a live scene read without exposing its payload', async () => {
  const fake = fakeSession();

  const report = await runDoctor(PROFILE_PATH, dependenciesFor(fake.session));

  assert.deepEqual(report, {
    schemaVersion: 1,
    status: 'ok',
    code: 'ok',
    server: { name: 'Fake Blender Bridge', version: '1.2.3' },
    sceneRead: true,
  });
  assert.deepEqual(fake.calls, [
    'initialize',
    'listTools',
    { method: 'callTool', name: 'get_objects_summary', args: undefined },
  ]);
  assert.equal(fake.closeCalls, 1);
  assert.doesNotMatch(JSON.stringify(report), /Not exposed in the report/);
});

test('runDoctor maps profile input failures without leaking inputs', async () => {
  const fake = fakeSession();
  const malformedProfile = await runDoctor(
    PROFILE_PATH,
    dependenciesFor(fake.session, {
      loadProfile: () => {
        throw profileError();
      },
    }),
  );
  assertErrorReport(malformedProfile, 'profile_invalid');
  assert.deepEqual(fake.calls, []);
  assert.equal(fake.closeCalls, 0);

  const missingProfile = await runDoctor(undefined, dependenciesFor(fake.session));
  assertErrorReport(missingProfile, 'profile_invalid');
  assert.deepEqual(fake.calls, []);
  assert.equal(fake.closeCalls, 0);
});

test('runDoctor maps start, initialization, and timeout failures', async () => {
  const startFailure = await runDoctor(PROFILE_PATH, {
    loadProfile: () => profile,
    openSession: async () => {
      throw sessionError('bridge_start_failed');
    },
  });
  assertErrorReport(startFailure, 'bridge_start_failed');

  const initializationFake = fakeSession({
    initialize: async () => {
      throw sessionError('initialize_failed');
    },
  });
  const initializationFailure = await runDoctor(
    PROFILE_PATH,
    dependenciesFor(initializationFake.session),
  );
  assertErrorReport(initializationFailure, 'initialize_failed');
  assert.deepEqual(initializationFake.calls, ['initialize']);
  assert.equal(initializationFake.closeCalls, 1);

  const timeoutFake = fakeSession({
    initialize: async () => {
      throw sessionError('timeout');
    },
  });
  const timeoutFailure = await runDoctor(
    PROFILE_PATH,
    dependenciesFor(timeoutFake.session),
  );
  assertErrorReport(timeoutFailure, 'timeout');
  assert.deepEqual(timeoutFake.calls, ['initialize']);
  assert.equal(timeoutFake.closeCalls, 1);
});

test('runDoctor maps tool-list failures and stops before the scene read', async () => {
  const malformedListFake = fakeSession({
    listTools: async () => ({ tools: 'not-an-array' }),
  });
  const malformedList = await runDoctor(
    PROFILE_PATH,
    dependenciesFor(malformedListFake.session),
  );
  assertErrorReport(malformedList, 'required_tool_missing');
  assert.deepEqual(malformedListFake.calls, ['initialize', 'listTools']);
  assert.equal(malformedListFake.closeCalls, 1);

  const missingToolFake = fakeSession({
    listTools: async () => [],
  });
  const missingTool = await runDoctor(
    PROFILE_PATH,
    dependenciesFor(missingToolFake.session),
  );
  assertErrorReport(missingTool, 'required_tool_missing');
  assert.deepEqual(missingToolFake.calls, ['initialize', 'listTools']);
  assert.equal(missingToolFake.closeCalls, 1);

  const listFailureFake = fakeSession({
    listTools: async () => {
      throw sessionError('protocol_failed');
    },
  });
  const listFailure = await runDoctor(
    PROFILE_PATH,
    dependenciesFor(listFailureFake.session),
  );
  assertErrorReport(listFailure, 'required_tool_missing');
  assert.deepEqual(listFailureFake.calls, ['initialize', 'listTools']);
  assert.equal(listFailureFake.closeCalls, 1);
});

test('runDoctor maps scene-tool failures and validates a non-array object payload', async () => {
  const errorResultFake = fakeSession({
    callTool: async () => ({
      isError: true,
      content: [{ type: 'text', text: FAKE_SECRET }],
    }),
  });
  const errorResult = await runDoctor(
    PROFILE_PATH,
    dependenciesFor(errorResultFake.session),
  );
  assertErrorReport(errorResult, 'scene_read_failed');
  assert.equal(errorResultFake.calls.length, 3);
  assert.equal(errorResultFake.closeCalls, 1);

  const malformedPayloadFake = fakeSession({
    callTool: async () => ({ structuredContent: [] }),
  });
  const malformedPayload = await runDoctor(
    PROFILE_PATH,
    dependenciesFor(malformedPayloadFake.session),
  );
  assertErrorReport(malformedPayload, 'scene_read_failed');
  assert.equal(malformedPayloadFake.calls.length, 3);
  assert.equal(malformedPayloadFake.closeCalls, 1);

  const callFailureFake = fakeSession({
    callTool: async () => {
      throw sessionError('protocol_failed');
    },
  });
  const callFailure = await runDoctor(
    PROFILE_PATH,
    dependenciesFor(callFailureFake.session),
  );
  assertErrorReport(callFailure, 'scene_read_failed');
  assert.equal(callFailureFake.calls.length, 3);
  assert.equal(callFailureFake.closeCalls, 1);
});

function runNode(args: string[]) {
  return new Promise<{ code: number | null; stdout: string; stderr: string }>(
    (resolve, reject) => {
      const child = spawn(process.execPath, args, {
        cwd: process.cwd(),
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let stdout = '';
      let stderr = '';
      child.stdout.setEncoding('utf8');
      child.stderr.setEncoding('utf8');
      child.stdout.on('data', (chunk) => {
        stdout += chunk;
      });
      child.stderr.on('data', (chunk) => {
        stderr += chunk;
      });
      child.once('error', reject);
      child.once('close', (code) => resolve({ code, stdout, stderr }));
    },
  );
}

test('blender-doctor emits one report through a deterministic stdio bridge', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'blender-doctor-test-'));
  const bridgePath = join(directory, 'fake-bridge.mjs');
  const transcriptPath = join(directory, 'transcript.jsonl');
  const profilePath = join(directory, 'profile.json');
  const invalidProfilePath = join(directory, 'profile-path-must-not-leak.json');

  try {
    await writeFile(
      bridgePath,
      `import fs from 'node:fs';
import readline from 'node:readline';
const transcript = process.env.BRIDGE_DOCTOR_TEST_TRANSCRIPT;
const replies = {
  initialize: { protocolVersion: '2025-03-26', serverInfo: { name: 'Temporary Fake Bridge', version: '9.8.7' }, capabilities: {} },
  'tools/list': { tools: [{ name: 'get_objects_summary', description: 'scene', inputSchema: { type: 'object', properties: {} } }] },
  'tools/call': { content: [{ type: 'text', text: '{"scene":"temporary scene"}' }], structuredContent: { scene: 'temporary scene' } },
};
readline.createInterface({ input: process.stdin }).on('line', (line) => {
  const request = JSON.parse(line);
  if (!Object.hasOwn(request, 'id')) return;
  fs.appendFileSync(transcript, JSON.stringify({ method: request.method, params: request.params }) + '\\n');
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: request.id, result: replies[request.method] }) + '\\n');
});
`,
    );
    await writeFile(
      profilePath,
      JSON.stringify({
        schemaVersion: 1,
        command: process.execPath,
        args: [bridgePath],
        env: { BRIDGE_DOCTOR_TEST_TRANSCRIPT: transcriptPath },
        startupTimeoutMs: 1_000,
        toolTimeoutMs: 1_000,
      }),
    );
    await writeFile(
      invalidProfilePath,
      JSON.stringify({ fake_secret: FAKE_SECRET }),
    );

    const success = await runNode([
      '--experimental-strip-types',
      'plugins/blender/scripts/doctor.ts',
      '--profile',
      profilePath,
    ]);
    assert.equal(success.code, 0);
    assert.match(success.stdout, /^.*\n$/);
    assert.equal(success.stdout.trim().split('\n').length, 1);
    assert.deepEqual(JSON.parse(success.stdout), {
      schemaVersion: 1,
      status: 'ok',
      code: 'ok',
      server: { name: 'Temporary Fake Bridge', version: '9.8.7' },
      sceneRead: true,
    });
    assert.deepEqual(
      (await readFile(transcriptPath, 'utf8'))
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line).method),
      ['initialize', 'tools/list', 'tools/call'],
    );

    const invalid = await runNode([
      '--experimental-strip-types',
      'plugins/blender/scripts/doctor.ts',
      '--profile',
      invalidProfilePath,
    ]);
    assert.equal(invalid.code, 1);
    assert.match(invalid.stdout, /^.*\n$/);
    assert.equal(invalid.stdout.trim().split('\n').length, 1);
    assert.deepEqual(JSON.parse(invalid.stdout), {
      schemaVersion: 1,
      status: 'error',
      code: 'profile_invalid',
    });
    assert.doesNotMatch(`${invalid.stdout}${invalid.stderr}`, new RegExp(FAKE_SECRET));
    assert.doesNotMatch(`${invalid.stdout}${invalid.stderr}`, new RegExp(invalidProfilePath));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
