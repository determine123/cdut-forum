import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {resolveImage} from '../media.js';

const origin = 'http://127.0.0.1:8190';
test('allow local images and remote HTTPS',()=>{
  assert.equal(resolveImage('/assets/icon-192.png', origin).href, origin+'/assets/icon-192.png');
  assert.equal(resolveImage('https://example.org/a?x=1', origin).hostname,'example.org');
});
test('block unauthorized schemes, credentials, and requests to non-image service paths',()=>{
  for (const url of ['http://example.org/x', 'data:image/svg+xml,<svg/>', 'javascript:alert(1)',
    'https://name:pass@example.org/x', '//evil.example/x', '/\\evil.example/x', '/assets/../auth/me',
    '/api/v1/admin/reports','https://[']) {
    assert.equal(resolveImage(url,origin),null,url);
  }
});
