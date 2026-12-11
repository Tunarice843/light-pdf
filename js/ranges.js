// 페이지 범위 해석 — 추출(F-12)과 나누기(F-13)가 함께 쓴다.
// 허용: 공백, 전각 쉼표·숫자, '~' / '〜' / '～' / 전각 하이픈. 중복 제거, 입력 순서 유지.

export function normalizeRangeText(text) {
  return String(text ?? '')
    .normalize('NFKC')
    .replace(/[、，;]/g, ',')
    .replace(/[〜～∼]/g, '~')
    .replace(/[‐‑‒–—―−]/g, '-');
}

/**
 * @param {string} text  예: "1-3, 5, 8~10"
 * @param {number} max   전체 쪽수
 * @returns {{ok:true, pages:number[]} | {ok:false, error:string}}
 */
export function parsePageRanges(text, max) {
  const src = normalizeRangeText(text).trim();
  if (!src) return { ok: false, error: '페이지를 입력하세요. 예: 1-3, 5, 8-10' };
  const tokens = src.split(',').map((t) => t.trim()).filter(Boolean);
  if (!tokens.length) return { ok: false, error: '페이지를 입력하세요. 예: 1-3, 5, 8-10' };
  const seen = new Set();
  const pages = [];
  for (const tok of tokens) {
    const m = /^(\d+)\s*(?:[-~]\s*(\d+))?$/.exec(tok);
    if (!m) return { ok: false, error: `'${tok}'은(는) 알 수 없는 형식입니다. 예: 1-3, 5, 8-10` };
    const a = parseInt(m[1], 10);
    const b = m[2] !== undefined ? parseInt(m[2], 10) : a;
    for (const n of [a, b]) {
      if (n < 1 || n > max) {
        return { ok: false, error: `${n}쪽은 없습니다. 1~${max} 사이의 쪽 번호를 입력하세요.` };
      }
    }
    if (a > b) return { ok: false, error: `'${tok}'은(는) 앞 숫자가 뒤 숫자보다 큽니다. 예: ${b}-${a}` };
    for (let n = a; n <= b; n++) {
      if (!seen.has(n)) { seen.add(n); pages.push(n); }
    }
  }
  return { ok: true, pages };
}

/**
 * 범위별 나누기: "1-3 / 4-10 / 11-20" → [[1,2,3],[4..10],[11..20]]
 */
export function parseRangeGroups(text, max) {
  const src = normalizeRangeText(text).trim();
  if (!src) return { ok: false, error: '범위를 입력하세요. 예: 1-3 / 4-10 / 11-20' };
  const parts = src.split(/[\/|]/).map((s) => s.trim()).filter(Boolean);
  if (!parts.length) return { ok: false, error: '범위를 입력하세요. 예: 1-3 / 4-10 / 11-20' };
  const groups = [];
  for (const part of parts) {
    const r = parsePageRanges(part, max);
    if (!r.ok) return r;
    groups.push(r.pages);
  }
  return { ok: true, groups };
}

/** [1,2,3,5,8,9,10] → "1-3, 5, 8-10" (sep=", ") */
export function formatPageList(pages, sep = ', ') {
  const out = [];
  let i = 0;
  while (i < pages.length) {
    let j = i;
    while (j + 1 < pages.length && pages[j + 1] === pages[j] + 1) j++;
    out.push(j > i ? `${pages[i]}-${pages[j]}` : `${pages[i]}`);
    i = j + 1;
  }
  return out.join(sep);
}
