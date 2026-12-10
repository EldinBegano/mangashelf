import { createSign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const ID = 'clbmdmdncefpfcailjnilghkldlkifif';
const API = 'https://chromewebstore.googleapis.com';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';

export function serviceAccountJwt(key, now = Math.floor(Date.now() / 1000)) {
  const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const body = `${enc({ alg: 'RS256', typ: 'JWT' })}.${enc({
    iss: key.client_email,
    scope: 'https://www.googleapis.com/auth/chromewebstore',
    aud: TOKEN_URL,
    iat: now,
    exp: now + 600,
  })}`;
  return `${body}.${createSign('RSA-SHA256').update(body).sign(key.private_key, 'base64url')}`;
}

export const uploadState = (b) => b?.uploadState ?? b?.lastAsyncUploadState;

async function call(method, url, headers, body) {
  const res = await fetch(url, { method, headers, body });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${url} ${res.status}: ${text}`);
  if (!url.startsWith(TOKEN_URL)) console.log(text);
  return JSON.parse(text);
}

async function main(zip) {
  const { access_token } = await call('POST', TOKEN_URL, { 'Content-Type': 'application/x-www-form-urlencoded' },
    new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: serviceAccountJwt(JSON.parse(process.env.CWS_SERVICE_ACCOUNT)),
    }));
  const auth = { Authorization: `Bearer ${access_token}` };
  const item = `/v2/publishers/${process.env.CWS_PUBLISHER_ID}/items/${ID}`;
  let status = await call('POST', `${API}/upload${item}:upload`, auth, readFileSync(zip));
  for (let i = 0; i < 30 && uploadState(status) === 'IN_PROGRESS'; i++) {
    await new Promise((r) => setTimeout(r, 5000));
    status = await call('GET', `${API}${item}:fetchStatus`, auth);
  }
  if (/IN_PROGRESS|FAIL/.test(uploadState(status) ?? '')) throw new Error('Upload not processed');
  await call('POST', `${API}${item}:publish`, auth);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv[2]).catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
