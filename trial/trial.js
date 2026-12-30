// 使い捨ての試作。ログインと、別の端末が作ったファイルを見つけられるかだけを確かめる。
const CLIENT_ID = '371138850355-bqkbed0uvobf96q8j1mknb6esmr35cne.apps.googleusercontent.com';
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const NAME = 'memo-app-trial.json';
const FILES = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';

const $ = id => document.getElementById(id);
const time = () => new Date().toLocaleTimeString('ja-JP');
const log = text => { $('log').textContent = `${time()} ${text}\n${$('log').textContent}`; };
const device = /Android/.test(navigator.userAgent) ? 'スマホ' : 'PC';
let token = null;
let started = 0;
let client;

log(`端末: ${device}、開き方: ${matchMedia('(display-mode: standalone)').matches ? 'ホーム画面のアプリ' : 'ブラウザ'}`);

const script = document.createElement('script');
script.src = 'https://accounts.google.com/gsi/client';
script.onerror = () => log('✕ Googleのログイン部品を読み込めませんでした');
script.onload = () => {
  client = google.accounts.oauth2.initTokenClient({
    client_id: CLIENT_ID,
    scope: SCOPE,
    prompt: '',
    callback: onToken,
    error_callback: e => log(`✕ ログインできませんでした（${e.type}）`),
  });
  $('login').disabled = false;
  log('準備ができました');
};
document.head.append(script);

function onToken(response) {
  if (response.error) {
    log(`✕ ログインできませんでした（${response.error}）`);
    return;
  }
  if (!google.accounts.oauth2.hasGrantedAllScopes(response, SCOPE)) {
    log('✕ ドライブの許可にチェックが入っていません。もう一度ログインしてください');
    return;
  }
  token = response.access_token;
  for (const id of ['write', 'read', 'clean']) $(id).disabled = false;
  log(`○ ログインできました（${((Date.now() - started) / 1000).toFixed(1)}秒、有効期間 ${Math.round(response.expires_in / 60)}分）`);
}

async function call(url, options = {}) {
  const res = await fetch(url, { ...options, headers: { ...options.headers, Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`${res.status} ${(await res.text()).match(/"message": "([^"]+)"/)?.[1] ?? ''}`);
  return res;
}

async function find() {
  const q = encodeURIComponent(`name = '${NAME}' and trashed = false`);
  return (await (await call(`${FILES}?q=${q}&fields=files(id,version)`)).json()).files;
}

const read = async id => (await call(`${FILES}/${id}?alt=media`)).json();

async function write() {
  const files = await find();
  const entry = `${device} ${time()}`;
  if (files.length) {
    const entries = [...(await read(files[0].id)).entries, entry];
    await call(`${UPLOAD}/${files[0].id}?uploadType=media`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ entries }),
    });
    log(`○ 既にあるファイルに書き足しました（${entry}）`);
    return;
  }
  const part = (type, value) => `--memo\r\nContent-Type: ${type}\r\n\r\n${JSON.stringify(value)}\r\n`;
  await call(`${UPLOAD}?uploadType=multipart`, {
    method: 'POST',
    headers: { 'Content-Type': 'multipart/related; boundary=memo' },
    body: `${part('application/json; charset=UTF-8', { name: NAME, mimeType: 'application/json' })}${part('application/json', { entries: [entry] })}--memo--`,
  });
  log(`○ 新しくファイルを作りました（${entry}）`);
}

async function show() {
  const files = await find();
  if (!files.length) {
    log('ファイルが見つかりません');
    return;
  }
  log(`○ 見つかりました（${files.length}個）\n   ${(await read(files[0].id)).entries.join('\n   ')}`);
}

async function clean() {
  const files = await find();
  for (const { id } of files) await call(`${FILES}/${id}`, { method: 'DELETE' });
  log(`○ 試験用のファイルを消しました（${files.length}個）`);
}

$('login').onclick = () => { started = Date.now(); client.requestAccessToken(); };
for (const [id, work] of [['write', write], ['read', show], ['clean', clean]]) {
  $(id).onclick = () => work().catch(e => log(`✕ 失敗しました: ${e.message}`));
}
