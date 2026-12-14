// Reads from a world server must not be steerable to other hosts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { getJson, MAX_REPLY_BYTES, normaliseServer } from '../city.mjs';

test('ordinary world servers are accepted and reduced to their origin', () => {
  assert.equal(normaliseServer('http://127.0.0.1:8402/anything?x=1'), 'http://127.0.0.1:8402');
  assert.equal(normaliseServer('https://city.example.com'), 'https://city.example.com');
});

test('metadata, link-local, credentials and non-http URLs are refused', () => {
  for (const bad of [
    'http://169.254.169.254',
    'http://169.254.170.2',
    'http://metadata.google.internal',
    'http://[fd00:ec2::254]',
    'http://100.100.100.200',
    'http://user:pass@city.example.com',
    'file:///etc/passwd',
    'ftp://city.example.com',
    'not a url',
  ]) {
    assert.throws(() => normaliseServer(bad), undefined, bad);
  }
});

const reply = (status, body, headers = {}) => async () => new Response(body, { status, headers });

test('redirects are refused, not followed', async () => {
  let seen;
  const fetchImpl = async (url, init) => {
    seen = init;
    return new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/latest/meta-data/' } });
  };
  await assert.rejects(getJson('http://city.example/api/state', { fetchImpl }), /redirected/);
  assert.equal(seen.redirect, 'manual');
});

test('oversized replies are refused', async () => {
  await assert.rejects(getJson('http://city.example/api/state', { fetchImpl: reply(200, '{}', { 'content-length': String(MAX_REPLY_BYTES + 1) }) }), /too large/);
  await assert.rejects(getJson('http://city.example/api/state', { fetchImpl: reply(200, `"${'x'.repeat(MAX_REPLY_BYTES)}"`) }), /too large/);
});

test('JSON replies come back parsed; other replies are explained', async () => {
  assert.deepEqual(await getJson('http://city.example/api/state', { fetchImpl: reply(200, '{"mode":"sim"}') }), { mode: 'sim' });
  await assert.rejects(getJson('http://city.example/api/state', { fetchImpl: reply(200, '<html>') }), /did not return JSON/);
  await assert.rejects(getJson('http://city.example/api/state', { fetchImpl: reply(500, 'x') }), /HTTP 500/);
});
