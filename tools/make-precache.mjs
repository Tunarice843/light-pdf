// 개발용: 서비스워커가 미리 캐시할 파일 목록(precache-list.js)을 다시 만든다.
// 사용법: node tools/make-precache.mjs   (앱 파일을 바꾼 뒤 커밋 전에 실행)
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const INCLUDE = ['index.html', 'manifest.webmanifest', 'css', 'js', 'vendor', 'icons'];
const SKIP = [/\.map$/, /\.md$/i, /(^|\/)LICENSE/i, /\.d\.m?ts$/];

function walk(p, out) {
  const st = statSync(p);
  if (st.isDirectory()) {
    for (const name of readdirSync(p).sort()) walk(join(p, name), out);
  } else {
    const rel = relative(ROOT, p).split(sep).join('/');
    if (!SKIP.some((re) => re.test(rel))) out.push(rel);
  }
}

const files = [];
for (const entry of INCLUDE) walk(join(ROOT, entry), files);

const hash = createHash('sha256');
for (const f of files) {
  hash.update(f);
  hash.update(readFileSync(join(ROOT, f)));
}
hash.update(readFileSync(join(ROOT, 'sw.js')));
const version = hash.digest('hex').slice(0, 12);

const list = ['./', ...files];
const body = `// 자동 생성 파일 — 직접 고치지 말고 'node tools/make-precache.mjs'로 다시 만드세요.
self.PRECACHE_VERSION = '${version}';
self.PRECACHE_LIST = ${JSON.stringify(list, null, 2)};
`;
writeFileSync(join(ROOT, 'precache-list.js'), body);
const bytes = files.reduce((n, f) => n + statSync(join(ROOT, f)).size, 0);
console.log(`precache-list.js: ${list.length}개 항목, ${(bytes / 1048576).toFixed(1)}MB, 버전 ${version}`);
