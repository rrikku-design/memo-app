// Googleへのログインと、許可（約1時間で切れる）の保管。
const CLIENT_ID = '371138850355-bqkbed0uvobf96q8j1mknb6esmr35cne.apps.googleusercontent.com';
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const KEY = 'memo-app-google-token';
const MARGIN = 60 * 1000; // 通信の途中で切れないよう、早めに切れたとみなす

const FAILURES = {
  popup_failed_to_open: 'ログインのウィンドウを開けませんでした。もう一度押してください',
  popup_closed: 'ログインが中断されました',
};

// google.accounts.oauth2 を返す。
export function loadGoogleScript() {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.onload = () => resolve(google.accounts.oauth2);
    script.onerror = () => { script.remove(); reject(new Error('読み込み失敗')); };
    document.head.append(script);
  });
}

export function createAuth({ storage, loadGoogle = loadGoogleScript, now = Date.now }) {
  let loading = null;

  function load() {
    loading ??= loadGoogle().catch(() => {
      loading = null;
      throw new Error('Googleに接続できませんでした。通信を確認してください');
    });
    return loading;
  }

  function token() {
    try {
      const saved = JSON.parse(storage.getItem(KEY));
      return saved && now() < saved.expiresAt - MARGIN ? saved.token : null;
    } catch {
      return null;
    }
  }

  // ウィンドウを開くので、必ずボタンを押した処理の中で呼ぶ。
  async function connect() {
    const google = await load();
    const response = await new Promise((resolve, reject) => {
      google.initTokenClient({
        client_id: CLIENT_ID,
        scope: SCOPE,
        prompt: '',
        callback: resolve,
        error_callback: e => reject(new Error(FAILURES[e.type] ?? 'ログインできませんでした')),
      }).requestAccessToken();
    });
    if (response.error) throw new Error('ログインできませんでした');
    if (!google.hasGrantedAllScopes(response, SCOPE)) throw new Error('ドライブの許可にチェックを入れてください');
    storage.setItem(KEY, JSON.stringify({
      token: response.access_token, expiresAt: now() + Number(response.expires_in) * 1000,
    }));
  }

  return {
    token,
    connect,
    forget: () => storage.removeItem(KEY),
    preload: () => { load().catch(() => {}); },
  };
}
