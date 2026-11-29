const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { test } = require('node:test');
const AsyncMutex = require('../../src/shared/utils/AsyncMutex');
const InputValidator = require('../../src/shared/security/InputValidator');

const root = resolve(__dirname, '../..');
const read = file => readFileSync(resolve(root, file), 'utf8');

test('the extension ships its manifest entry points and valid scripts', () => {
  const manifest = JSON.parse(read('manifest.json'));
  assert.equal(manifest.manifest_version, 3);
  const files = new Set([manifest.background.service_worker]);
  for (const entry of manifest.content_scripts) {
    for (const file of entry.js) files.add(file);
  }
  for (const page of [manifest.action.default_popup, 'settings.html']) {
    const html = read(page);
    for (const [, script] of html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)) {
      files.add(script);
    }
  }
  for (const file of files) {
    execFileSync(process.execPath, ['--check'], { input: read(file) });
  }
});

test('live chat operations remain serialized when the first operation fails', async () => {
  const mutex = new AsyncMutex();
  const trace = [];
  const gate = Promise.withResolvers();
  const started = Promise.withResolvers();
  const first = mutex.withLock(async () => {
    trace.push('first');
    started.resolve();
    await gate.promise;
    throw new Error('synthetic failure');
  });
  const failure = assert.rejects(first, /synthetic failure/);
  const second = mutex.withLock(async () => { trace.push('second'); });
  await started.promise;
  assert.deepEqual(trace, ['first']);
  gate.resolve();
  await Promise.all([failure, second]);
  assert.deepEqual(trace, ['first', 'second']);
});

test('a YouTube live stream URL produces a video ID and an unrelated site is rejected', () => {
  const validator = new InputValidator();
  const accepted = validator.validateYouTubeUrl('https://www.youtube.com/watch?v=abcdefghijk');
  assert.equal(accepted.isValid, true);
  assert.equal(accepted.videoId, 'abcdefghijk');
  assert.equal(validator.validateYouTubeUrl('https://example.test/watch?v=abcdefghijk').isValid, false);
});
