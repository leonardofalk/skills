import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';

import {
  FdmContractError,
  canonicalJson,
  fingerprintFdmJobV1,
  parseBounds6,
  parseFdmJobV1,
  parseHexSha256,
} from '../scripts/lib/fdm-contract.ts';

const fingerprint = 'a'.repeat(64);

function validJob() {
  return {
    schemaVersion: 1,
    profileName: 'creality-k2',
    sourceSnapshot: {
      path: '/mnt/c/Users/leonardo/scenes/scene-snapshot.v1.json',
      fingerprint,
    },
    objectName: 'Body Main',
    targetHeightMm: 400,
    verticalAxis: 'Z',
    outputDirectory: '/mnt/c/Users/leonardo/print-jobs',
  };
}

function contractError(code: string, path: string) {
  return (error: unknown) => {
    assert.ok(error instanceof FdmContractError);
    assert.equal(error.name, 'FdmContractError');
    assert.equal(error.code, code);
    assert.equal(error.path, path);
    return true;
  };
}

test('parseHexSha256 accepts lowercase SHA-256 and retains supplied error pointers', () => {
  assert.equal(parseHexSha256(fingerprint, ''), fingerprint);
  for (const value of ['A'.repeat(64), 'a'.repeat(63), `${'a'.repeat(63)}g`, 4]) {
    const path = value === 4 ? '/sourceSnapshot/fingerprint' : '';
    assert.throws(() => parseHexSha256(value, path), contractError('fingerprint_invalid', path));
  }
});

test('parseBounds6 accepts and freezes ordered finite bounds', () => {
  const input = [0, 1, 2, 3, 4, 5];
  const bounds = parseBounds6(input, '/bounds');
  assert.deepEqual(bounds, input);
  assert.notEqual(bounds, input);
  assert.ok(Object.isFrozen(bounds));
});

test('parseBounds6 rejects invalid shape, values, and every inverted axis', () => {
  const invalid = [
    {}, [0, 1, 2, 3, 4], [0, 1, '2', 3, 4, 5],
    [0, 1, Number.NaN, 3, 4, 5], [0, 1, Infinity, 3, 4, 5],
    [0, 1, -Infinity, 3, 4, 5], [4, 1, 2, 3, 4, 5],
    [0, 5, 2, 3, 4, 5], [0, 1, 6, 3, 4, 5],
  ];
  for (const value of invalid) {
    assert.throws(() => parseBounds6(value, '/bounds'), contractError('job_invalid', '/bounds'));
  }
});

test('canonicalJson sorts keys, preserves arrays, and matches the fixed hash vector', () => {
  const expected = '{"a":1,"b":[true,"x"]}';
  assert.equal(canonicalJson({ b: [true, 'x'], a: 1 }), expected);
  assert.equal(canonicalJson({ a: 1, b: [true, 'x'] }), expected);
  assert.equal(canonicalJson([3, 1, 2]), '[3,1,2]');
  assert.equal(
    createHash('sha256').update(expected).digest('hex'),
    '63e8063d9dc6f0fd5a24b4706818a165fd57c3531b74466cf5dea62bff09b0b6',
  );
});

test('canonicalJson rejects non-finite numbers at the first invalid pointer', () => {
  assert.throws(() => canonicalJson(Number.NaN), contractError('job_invalid', ''));
  assert.throws(() => canonicalJson({ a: Infinity }), contractError('job_invalid', '/a'));
  assert.throws(() => canonicalJson({ a: [0, -Infinity] }), contractError('job_invalid', '/a/1'));
});

test('parseFdmJobV1 returns an exact deeply frozen clone and stable fingerprints', () => {
  const input = validJob();
  const job = parseFdmJobV1(input);
  assert.deepEqual(job, input);
  assert.notEqual(job, input);
  assert.notEqual(job.sourceSnapshot, input.sourceSnapshot);
  assert.ok(Object.isFrozen(job));
  assert.ok(Object.isFrozen(job.sourceSnapshot));
  assert.match(fingerprintFdmJobV1(job), /^[0-9a-f]{64}$/);
  assert.equal(fingerprintFdmJobV1(job), fingerprintFdmJobV1(parseFdmJobV1({ ...validJob() })));
  assert.notEqual(
    fingerprintFdmJobV1(job),
    fingerprintFdmJobV1(parseFdmJobV1({ ...validJob(), targetHeightMm: 401 })),
  );
});

test('parseFdmJobV1 rejects strict-shape and scalar violations', () => {
  const missing = validJob();
  delete (missing as Partial<ReturnType<typeof validJob>>).objectName;
  const cases: Array<[unknown, string, string]> = [
    [{ ...validJob(), extra: true }, 'job_invalid', ''],
    [missing, 'job_invalid', ''],
    [{ ...validJob(), fingerprint }, 'job_invalid', ''],
    [{ ...validJob(), schemaVersion: 2 }, 'job_invalid', '/schemaVersion'],
    [{ ...validJob(), profileName: 'other' }, 'profile_mismatch', '/profileName'],
    [{ ...validJob(), sourceSnapshot: null }, 'snapshot_invalid', '/sourceSnapshot'],
    [{ ...validJob(), sourceSnapshot: { ...validJob().sourceSnapshot, extra: true } }, 'snapshot_invalid', '/sourceSnapshot'],
    [{ ...validJob(), sourceSnapshot: { ...validJob().sourceSnapshot, fingerprint: 'bad' } }, 'fingerprint_invalid', '/sourceSnapshot/fingerprint'],
    [{ ...validJob(), targetHeightMm: 0 }, 'job_invalid', '/targetHeightMm'],
    [{ ...validJob(), targetHeightMm: -1 }, 'job_invalid', '/targetHeightMm'],
    [{ ...validJob(), targetHeightMm: Number.NaN }, 'job_invalid', '/targetHeightMm'],
    [{ ...validJob(), targetHeightMm: Infinity }, 'job_invalid', '/targetHeightMm'],
    [{ ...validJob(), targetHeightMm: '4' }, 'job_invalid', '/targetHeightMm'],
    [{ ...validJob(), verticalAxis: 'x' }, 'job_invalid', '/verticalAxis'],
  ];
  for (const [value, code, path] of cases) {
    assert.throws(() => parseFdmJobV1(value), contractError(code, path));
  }
  for (const axis of ['X', 'Y', 'Z']) assert.equal(parseFdmJobV1({ ...validJob(), verticalAxis: axis }).verticalAxis, axis);
});

test('FdmContractError path is readonly at runtime', () => {
  const error = new FdmContractError('job_invalid', '/value', 'invalid');
  assert.throws(() => { (error as { path: string }).path = '/changed'; }, TypeError);
  assert.equal(error.path, '/value');
});

test('parseFdmJobV1 enforces source snapshot path boundaries', () => {
  assert.equal(parseFdmJobV1(validJob()).sourceSnapshot.path, validJob().sourceSnapshot.path);
  const invalid = [
    'mnt/c/scene-snapshot.v1.json', '/mnt/c/other.json',
    '/mnt/c/scene-snapshot.v1.json.bak', '/mnt//c/scene-snapshot.v1.json',
    '/mnt/./scene-snapshot.v1.json', '/mnt/c/../scene-snapshot.v1.json',
    '/mnt/c\\scene-snapshot.v1.json', '/mnt/c/bad\0/scene-snapshot.v1.json',
    '/mnt/c/bad\r/scene-snapshot.v1.json', '/mnt/c/bad\n/scene-snapshot.v1.json',
  ];
  for (const path of invalid) {
    const value = validJob();
    value.sourceSnapshot.path = path;
    assert.throws(() => parseFdmJobV1(value), contractError('path_invalid', '/sourceSnapshot/path'));
  }
});

test('parseFdmJobV1 enforces object-name boundaries while allowing internal whitespace', () => {
  assert.equal(parseFdmJobV1(validJob()).objectName, 'Body Main');
  for (const objectName of [4, '', '   ', 'bad\0name', 'bad\rname', 'bad\nname']) {
    assert.throws(
      () => parseFdmJobV1({ ...validJob(), objectName }),
      contractError('job_invalid', '/objectName'),
    );
  }
});

test('parseFdmJobV1 accepts only the exact output-directory grammar', () => {
  const accepted = ['/mnt/a/x', '/mnt/z/one/two', '/mnt/c/Users/leonardo/print-jobs', '/mnt/d/cache.v1/v1.0'];
  for (const outputDirectory of accepted) {
    assert.equal(parseFdmJobV1({ ...validJob(), outputDirectory }).outputDirectory, outputDirectory);
  }
  const rejected = [
    '/mnt/a', '/mnt/a/', '/mnt/A/job', '/mnt/aa/job', '/tmp/a/job', '/mnt/a//job',
    '/mnt/a/./job', '/mnt/a/../job', '/mnt/a/job\\nested', '/mnt/a/job\0nested',
    '/mnt/a/job\nnested', '/mnt/a/job\rnested', '/mnt/a/job name', '/mnt/a/_job',
  ];
  for (const outputDirectory of rejected) {
    assert.throws(
      () => parseFdmJobV1({ ...validJob(), outputDirectory }),
      contractError('path_invalid', '/outputDirectory'),
    );
  }
});
