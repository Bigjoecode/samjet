import test from 'node:test';
import assert from 'node:assert/strict';
import { isNewer, parseVersion } from '../src/shared/version.js';

test('which version is newer', () => {
  assert.equal(isNewer('v0.2.0', '0.1.0'), true);
  assert.equal(isNewer('0.1.0', '0.1.0'), false);
  assert.equal(isNewer('0.10.0', '0.9.5'), true);
  assert.equal(isNewer('1.0.0', '1.0.0-beta.2'), true);
  assert.equal(isNewer('1.0.0-beta.10', '1.0.0-beta.2'), true);
  assert.equal(isNewer('1.0.0-beta', '1.0.0'), false);
  assert.equal(isNewer('0.0.9', '0.1.0'), false);
  assert.equal(isNewer('nonsense', '0.1.0'), false);
  assert.deepEqual(parseVersion('v2'), { parts: [2, 0, 0], pre: '' });
});
