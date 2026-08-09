import { test } from 'node:test';
import assert from 'node:assert/strict';
import { excludedCategory, isExcluded } from '../scripts/lib/exclusions.ts';

test('categorises each fixed exclusion glob correctly', () => {
  assert.equal(excludedCategory('package-lock.json', false), 'lockfile');
  assert.equal(excludedCategory('api/go.sum', false), 'lockfile');
  assert.equal(excludedCategory('node_modules/left-pad/index.js', false), 'vendored');
  assert.equal(excludedCategory('services/api/vendor/lib.go', false), 'vendored');
  assert.equal(excludedCategory('dist/bundle.js', false), 'build-output');
  assert.equal(excludedCategory('web/app.min.js', false), 'build-output');
  assert.equal(excludedCategory('__pycache__/mod.cpython-312.pyc', false), 'bytecode');
  assert.equal(excludedCategory('pkg/api.pb.go', false), 'generated');
  assert.equal(excludedCategory('src/__snapshots__/App.test.tsx.snap', false), 'snapshot');
  assert.equal(excludedCategory('img/photo.png', true), 'binary');
});

test('never excludes go.mod, package.json, pyproject.toml, requirements.txt, migrations/, *.svg, or test files', () => {
  const survivors = [
    'go.mod',
    'package.json',
    'pyproject.toml',
    'requirements.txt',
    'migrations/0001_init.sql',
    'assets/icon.svg',
    'plugins/lgtm/tests/fetch-pr.test.ts',
  ];
  for (const path of survivors) {
    assert.equal(excludedCategory(path, false), null, `${path} must never be excluded`);
    assert.equal(isExcluded(path, false), false);
  }
});
