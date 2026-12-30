// 同期ファイルの形式と、Googleドライブとの通信。
import { isMemo } from './backup.js';

const APP = 'memo-app-sync';
const VERSION = 1;
const NAME = 'memo-app-data.json';
const FILES = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';

export class SyncError extends Error {
  // kind: 'auth' | 'offline' | 'damaged' | 'newer' | 'server'
  constructor(kind, detail = '') {
    super(`${kind} ${detail}`.trim());
    this.kind = kind;
  }
}

export const encodeFile = memos => JSON.stringify({ app: APP, version: VERSION, memos });

export function decodeFile(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new SyncError('damaged');
  }
  if (data?.app !== APP || !Number.isInteger(data.version)) throw new SyncError('damaged');
  if (data.version > VERSION) throw new SyncError('newer');
  if (!Array.isArray(data.memos) || !data.memos.every(m => isMemo(m, { allowDeleted: true }))) {
    throw new SyncError('damaged');
  }
  return data.memos;
}

export function createDrive({ getToken, fetch = globalThis.fetch.bind(globalThis) }) {
  async function call(url, { headers, ...options } = {}) {
    const token = getToken();
    if (!token) throw new SyncError('auth');
    let response;
    try {
      response = await fetch(url, {
        ...options, cache: 'no-store', headers: { ...headers, Authorization: `Bearer ${token}` },
      });
    } catch (error) {
      throw new SyncError('offline', error.message);
    }
    if (response.status === 401) throw new SyncError('auth');
    if (!response.ok) throw new SyncError('server', String(response.status));
    return response;
  }

  const body = async response => {
    try {
      return await response.text();
    } catch (error) {
      throw new SyncError('offline', error.message); // 受信の途中で切れた
    }
  };
  const json = async response => JSON.parse(await body(response));
  const JSON_TYPE = { 'Content-Type': 'application/json; charset=UTF-8' };

  return {
    async list() {
      const query = new URLSearchParams({
        q: `name = '${NAME}' and trashed = false`, orderBy: 'createdTime', fields: 'files(id,version)',
      });
      return (await json(await call(`${FILES}?${query}`))).files;
    },
    read: async id => body(await call(`${FILES}/${id}?alt=media`)),
    version: async id => (await json(await call(`${FILES}/${id}?fields=version`))).version,
    async update(id, text) {
      await call(`${UPLOAD}/${id}?uploadType=media`, { method: 'PATCH', headers: JSON_TYPE, body: text });
    },
    async create(text) {
      const boundary = `memo-${crypto.randomUUID()}`;
      const part = value => `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${value}\r\n`;
      await call(`${UPLOAD}?uploadType=multipart`, {
        method: 'POST',
        headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
        body: `${part(JSON.stringify({ name: NAME, mimeType: 'application/json' }))}${part(text)}--${boundary}--`,
      });
    },
    async trash(id) {
      await call(`${FILES}/${id}`, { method: 'PATCH', headers: JSON_TYPE, body: JSON.stringify({ trashed: true }) });
    },
  };
}
