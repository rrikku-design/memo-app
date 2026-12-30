// 偽のGoogle。ログイン部品とドライブへの通信を横取りし、メモリ上のファイルで応える。
const GSI = `window.google = { accounts: { oauth2: {
  hasGrantedAllScopes: () => true,
  initTokenClient: config => ({ requestAccessToken() {
    setTimeout(() => config.callback({ access_token: 'T', expires_in: 3600 }), 0);
  } }),
} } };`;

export async function fakeGoogle(page) {
  const google = { files: [], requests: [], mode: 'ok', next: 1 }; // mode: 'ok' | 'offline' | 'expired'
  google.memos = () => JSON.parse(google.files[0].text).memos;
  google.edit = fn => {
    const data = JSON.parse(google.files[0].text);
    data.memos = data.memos.map(fn);
    google.files[0].text = JSON.stringify(data);
  };

  function answer({ method, url, postData = '' }) {
    const { pathname, searchParams } = new URL(url);
    if (pathname === '/gsi/client') return [200, GSI, 'text/javascript'];
    if (google.mode === 'expired') return [401, '{}'];
    const file = google.files.find(f => f.id === pathname.split('/').at(-1));
    if (method === 'GET' && !file) return [200, JSON.stringify({ files: google.files.map(({ id }) => ({ id })) })];
    if (method === 'GET') return [200, file.text];
    if (method === 'POST') {
      const text = postData.split('\r\n\r\n')[2].split('\r\n--')[0];
      google.files.push({ id: `f${google.next++}`, text });
    } else if (searchParams.get('uploadType') === 'media') {
      file.text = postData;
    } else {
      google.files = google.files.filter(f => f !== file);
    }
    return [200, '{}'];
  }

  page.on('Fetch.requestPaused', async ({ requestId, request }) => {
    google.requests.push(`${request.method} ${request.url}`);
    if (google.mode === 'offline') {
      await page.send('Fetch.failRequest', { requestId, errorReason: 'InternetDisconnected' });
      return;
    }
    const [responseCode, body, type = 'application/json'] = request.method === 'OPTIONS' ? [204, ''] : answer(request);
    await page.send('Fetch.fulfillRequest', {
      requestId, responseCode, body: Buffer.from(body).toString('base64'),
      responseHeaders: Object.entries({
        'Content-Type': `${type}; charset=utf-8`,
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'authorization, content-type',
        'Access-Control-Allow-Methods': 'GET, POST, PATCH',
      }).map(([name, value]) => ({ name, value })),
    });
  });
  await page.send('Fetch.enable', {
    patterns: ['https://accounts.google.com/*', 'https://www.googleapis.com/*'].map(urlPattern => ({ urlPattern })),
  });
  return google;
}
