import test from 'node:test';
import assert from 'node:assert/strict';
import { requestToken } from '../src/features/rooms/haxballCaptcha.js';

// Fake fetch that records the request and answers like Haxball's backend.
function fakeFetch(answer, status = 200) {
  const calls = [];
  const fn = async (url, options) => {
    calls.push({ url, body: new URLSearchParams(options.body) });
    return { ok: status === 200, status, json: async () => answer };
  };
  return { fn, calls };
}

test('creating a room: asks api/host with an empty token and the solved reCAPTCHA', async () => {
  const { fn, calls } = fakeFetch({ data: { action: 'connect', url: 'wss://p2p2.haxball.com/host', token: 'thr1.ROOM' } });
  assert.deepEqual(await requestToken({ rcr: 'g-solved', fetchFn: fn }), { token: 'thr1.ROOM' });
  assert.equal(calls[0].url, 'https://www.haxball.com/rs/api/host');
  assert.equal(calls[0].body.get('token'), '');
  assert.equal(calls[0].body.get('rcr'), 'g-solved');
});

test('joining a room: asks api/client with the room id', async () => {
  const { fn, calls } = fakeFetch({ data: { action: 'connect', token: 'client-token' } });
  assert.deepEqual(await requestToken({ roomId: 'abc', rcr: 'g', fetchFn: fn }), { token: 'client-token' });
  assert.equal(calls[0].url, 'https://www.haxball.com/rs/api/client');
  assert.equal(calls[0].body.get('room'), 'abc');
  assert.equal(calls[0].body.has('token'), false);
});

test('without a solved captcha, Haxball answers with the Google sitekey to show', async () => {
  const { fn } = fakeFetch({ data: { action: 'recaptcha', sitekey: '6Lsite', cf_sitekey: '0x4cf' } });
  assert.deepEqual(await requestToken({ fetchFn: fn }), { sitekey: '6Lsite' });
});

test('HTTP errors and unknown answers are errors', async () => {
  await assert.rejects(requestToken({ fetchFn: fakeFetch({}, 500).fn }), /HTTP 500/);
  await assert.rejects(requestToken({ fetchFn: fakeFetch({ data: { action: 'nope' } }).fn }), /Unexpected answer/);
});

test('a room without a token has no real link', async () => {
  const { isRealRoomLink } = await import('../src/features/rooms/haxballCaptcha.js');
  assert.equal(isRealRoomLink('https://www.haxball.com/play?c=null'), false);
  assert.equal(isRealRoomLink('https://www.haxball.com/play?c='), false);
  assert.equal(isRealRoomLink(undefined), false);
  assert.equal(isRealRoomLink('https://www.haxball.com/play?c=31IBNI3w4F0'), true);
  assert.equal(isRealRoomLink('https://www.haxball.com/play?c=31IBNI3w4F0&p=1'), true);
});

test('applyRoomToken checks the token first and gives the room the refreshed one', async () => {
  const { applyRoomToken } = await import('../src/features/rooms/haxballCaptcha.js');
  const room = { token: 'old' };
  const utils = { generateRoomId: async ({ token }) => (token === 'good' ? { roomId: 'abc', newToken: 'fresh' } : Promise.reject()) };
  assert.deepEqual(await applyRoomToken(room, 'good', utils), { roomId: 'abc', newToken: 'fresh' });
  assert.equal(room.token, 'fresh');
  await assert.rejects(applyRoomToken(room, 'bad', utils), /rejected/);
  assert.equal(room.token, 'fresh', 'a rejected token does not touch the room');
});
