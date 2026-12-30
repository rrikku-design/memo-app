import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAuth } from '../js/auth.js';
import { fakeStorage } from './fakes.js';

function setup(respond, { storage = fakeStorage(), granted = true } = {}) {
  const clock = { now: 1000 };
  const configs = [];
  const google = {
    initTokenClient: config => {
      configs.push(config);
      return { requestAccessToken: () => respond(config) };
    },
    hasGrantedAllScopes: () => granted,
  };
  const auth = createAuth({ storage, loadGoogle: async () => google, now: () => clock.now });
  return { auth, clock, configs, storage };
}
const ok = c => c.callback({ access_token: 'T', expires_in: 3600 });

test('ログインすると許可が使え、期限の60秒前に切れる', async () => {
  const { auth, clock, configs } = setup(ok);
  assert.equal(auth.token(), null);
  await auth.connect();
  assert.equal(auth.token(), 'T');
  assert.equal(configs[0].scope, 'https://www.googleapis.com/auth/drive.file');
  assert.equal(configs[0].prompt, '');
  clock.now += 3540 * 1000 - 1;
  assert.equal(auth.token(), 'T');
  clock.now += 1;
  assert.equal(auth.token(), null);
});

test('開き直しても期限までは使え、忘れさせると消える', async () => {
  const { auth, storage } = setup(ok);
  await auth.connect();
  const reopened = setup(ok, { storage }).auth;
  assert.equal(reopened.token(), 'T');
  reopened.forget();
  assert.equal(auth.token(), null);
});

test('失敗したときは、画面に出せる理由で知らせる', async () => {
  await assert.rejects(setup(ok, { granted: false }).auth.connect(), /ドライブの許可にチェックを入れてください/);
  await assert.rejects(setup(c => c.error_callback({ type: 'popup_closed' })).auth.connect(), /中断/);
  await assert.rejects(setup(c => c.error_callback({ type: 'popup_failed_to_open' })).auth.connect(), /ウィンドウを開けませんでした/);
  await assert.rejects(setup(c => c.callback({ error: 'access_denied' })).auth.connect(), /ログインできませんでした/);
});

test('Googleの部品を読み込めなくても、次に押したときに読み直す', async () => {
  let online = false;
  const google = { initTokenClient: c => ({ requestAccessToken: () => ok(c) }), hasGrantedAllScopes: () => true };
  const auth = createAuth({
    storage: fakeStorage(),
    loadGoogle: async () => { if (!online) throw new Error('x'); return google; },
  });
  auth.preload();
  await assert.rejects(auth.connect(), /Googleに接続できませんでした/);
  online = true;
  await auth.connect();
  assert.equal(auth.token(), 'T');
});
