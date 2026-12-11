// 테스트용 샘플 PDF를 tests/fixtures/에 만든다. (개발용 — 앱에는 포함되지 않음)
// 한글 글꼴은 Windows의 맑은 고딕(C:\Windows\Fonts\malgun.ttf)을 부분 임베드한다.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { PDFDocument, StandardFonts, degrees, rgb, PDFString } from '../vendor/pdf-lib/pdf-lib.esm.min.js';

const require = createRequire(import.meta.url);
const fontkit = require('./lib/fontkit.umd.min.cjs');
const OUT = fileURLToPath(new URL('./fixtures/', import.meta.url));
mkdirSync(OUT, { recursive: true });
const save = (name, bytes) => { writeFileSync(OUT + name, bytes); return name; };
const A4 = [595.28, 841.89];

const FONT_CANDIDATES = ['C:/Windows/Fonts/malgun.ttf', 'C:/Windows/Fonts/NanumGothic.ttf', '/usr/share/fonts/truetype/nanum/NanumGothic.ttf'];
const fontPath = FONT_CANDIDATES.find((p) => existsSync(p));
const expect = {};

// ── 1. 한글·영문 텍스트 PDF 5쪽(한글 글꼴 임베드) ──
export const KOREAN_SENTENCE = '가벼운 PDF 뷰어로 한글 문장을 복사합니다.';
const KOREAN_PAGES = [
  ['가벼운 PDF 테스트 문서', KOREAN_SENTENCE, 'Light PDF viewer test page one.', '이 문서는 자동 테스트용입니다.'],
  ['둘째 쪽: 검색 확인', '가벼운 마음으로 읽는 문서', 'Search keyword appears here: Light.', '문서 검색이 잘 되는지 봅니다.'],
  ['셋째 쪽', '이 쪽에는 찾는 단어가 없습니다.', 'Nothing to find on this page.', '대한민국 서울특별시'],
  ['넷째 쪽: 가벼운 편집', '가벼운 도구, 가벼운 파일', 'LIGHT weight tools.', '문서를 합치고 나눕니다.'],
  ['다섯째 쪽', '마지막 쪽입니다.', 'The last page.', '끝.'],
];
if (fontPath) {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const font = await doc.embedFont(readFileSync(fontPath), { subset: true });
  KOREAN_PAGES.forEach((lines, i) => {
    const page = doc.addPage(A4);
    page.drawText(lines[0], { x: 60, y: 760, size: 22, font });
    lines.slice(1).forEach((t, k) => page.drawText(t, { x: 60, y: 700 - k * 40, size: 16, font }));
    page.drawText(`- ${i + 1} -`, { x: 280, y: 40, size: 11, font });
  });
  save('korean.pdf', await doc.save());
  const all = KOREAN_PAGES.flat().join('\n');
  const count = (w) => all.toLowerCase().split(w.toLowerCase()).length - 1;
  expect.korean = { pages: 5, sentence: KOREAN_SENTENCE, search: { '가벼운': count('가벼운'), '문서': count('문서'), 'light': count('light') } };
} else {
  expect.korean = { skipped: '한글 TTF 글꼴을 찾지 못함' };
}

// ── 2. 임베드하지 않은 CJK 글꼴(Adobe-Korea1, UniKS-UCS2-H) 한글 PDF ──
const NONEMBED_TEXT = '비임베드 한글 글꼴 시험';
{
  const hex = Array.from(NONEMBED_TEXT).map((c) => c.codePointAt(0).toString(16).padStart(4, '0')).join('').toUpperCase();
  const content = `BT /F1 28 Tf 60 720 Td <${hex}> Tj ET\nBT /F2 14 Tf 60 680 Td (Non-embedded Korean font) Tj ET`;
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R /F2 8 0 R >> >> /Contents 4 0 R >>',
    { stream: content },
    '<< /Type /Font /Subtype /Type0 /BaseFont /HYSMyeongJo-Medium /Encoding /UniKS-UCS2-H /DescendantFonts [6 0 R] >>',
    '<< /Type /Font /Subtype /CIDFontType0 /BaseFont /HYSMyeongJo-Medium /CIDSystemInfo << /Registry (Adobe) /Ordering (Korea1) /Supplement 1 >> /FontDescriptor 7 0 R /DW 1000 >>',
    '<< /Type /FontDescriptor /FontName /HYSMyeongJo-Medium /Flags 6 /FontBBox [0 -148 1001 880] /ItalicAngle 0 /Ascent 880 /Descent -148 /CapHeight 880 /StemV 91 >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  save('korean-nonembed.pdf', writeRawPdf(objs));
  expect.nonembed = { text: NONEMBED_TEXT };
}

// ── 3. 'Page N'이 크게 적힌 500쪽 (+ 편집 테스트용 10쪽, 성능 측정용 100쪽) ──
for (const n of [500, 10, 100]) {
  const doc = await PDFDocument.create();
  const f = await doc.embedFont(StandardFonts.HelveticaBold);
  const body = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= n; i++) {
    const page = doc.addPage(A4);
    page.drawText(`Page ${i}`, { x: 120, y: 420, size: 72, font: f, color: rgb(0.1, 0.1, 0.1) });
    if (n === 100) {
      for (let k = 0; k < 30; k++) page.drawText(`Line ${k + 1} of page ${i}: the quick brown fox jumps over the lazy dog.`, { x: 60, y: 380 - k * 11, size: 9, font: body });
    }
  }
  save(`pages${n}.pdf`, await doc.save());
  expect[`pages${n}`] = { pages: n };
}

// ── 3-1. 성능 측정용: 약 10MB·100쪽 (쪽마다 사진처럼 무거운 이미지) ──
{
  const doc = await PDFDocument.create();
  const f = await doc.embedFont(StandardFonts.HelveticaBold);
  const imgs = [];
  let seed = 12345;
  const rnd = () => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return seed >>> 16; };
  for (let k = 0; k < 7; k++) imgs.push(await doc.embedPng(makeNoisePng(1000, 1000, rnd)));
  for (let i = 1; i <= 100; i++) {
    const page = doc.addPage(A4);
    page.drawImage(imgs[i % 7], { x: 40, y: 200, width: 515, height: 515 });
    page.drawText(`Big ${i}`, { x: 60, y: 760, size: 40, font: f });
  }
  const bytes = await doc.save();
  save('big100.pdf', bytes);
  expect.big100 = { pages: 100, mb: +(bytes.length / 1048576).toFixed(1) };
}

// ── 4. 가로/세로 섞인 PDF ──
{
  const doc = await PDFDocument.create();
  const f = await doc.embedFont(StandardFonts.Helvetica);
  const sizes = [A4, [A4[1], A4[0]], A4, [A4[1], A4[0]]];
  sizes.forEach((s, i) => {
    const page = doc.addPage(s);
    page.drawText(`Mixed ${i + 1} ${s[0] > s[1] ? 'landscape' : 'portrait'}`, { x: 60, y: s[1] - 100, size: 30, font: f });
  });
  save('mixed.pdf', await doc.save());
  expect.mixed = { pages: 4, landscape: [2, 4] };
}

// ── 5. 원래부터 /Rotate 90이 들어있는 PDF (2쪽) ──
{
  const doc = await PDFDocument.create();
  const f = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= 3; i++) {
    const page = doc.addPage(A4);
    page.drawText(`Rotated sample ${i}`, { x: 60, y: 760, size: 30, font: f });
    if (i === 2) page.setRotation(degrees(90));
  }
  save('rotated.pdf', await doc.save());
  expect.rotated = { pages: 3, rotate: [0, 90, 0] };
}

// ── 6. 이미지만 있는 스캔형 PDF ──
{
  const doc = await PDFDocument.create();
  const png = await doc.embedPng(makeScanPng(620, 877));
  for (let i = 0; i < 2; i++) {
    const page = doc.addPage(A4);
    page.drawImage(png, { x: 0, y: 0, width: A4[0], height: A4[1] });
  }
  save('scan.pdf', await doc.save());
  expect.scan = { pages: 2 };
}

// ── 7. 암호(1234) PDF — RC4 40비트 표준 보안 ──
{
  save('encrypted.pdf', makeEncryptedPdf('1234', 3));
  expect.encrypted = { pages: 3, password: '1234' };
}

// ── 8. 손상된 파일, PDF가 아닌 파일 ──
{
  const junk = Buffer.alloc(4000);
  for (let i = 0; i < junk.length; i++) junk[i] = (i * 7919) % 251;
  save('corrupt.pdf', Buffer.concat([Buffer.from('%PDF-1.7\n1 0 obj\n<< /Type /Catalog'), junk]));
  save('not-a-pdf.pdf', Buffer.from('이것은 PDF가 아닌 텍스트 파일입니다.\n'));
}

// ── 9. 링크·양식 필드가 있는 PDF ──
{
  const doc = await PDFDocument.create();
  const f = await doc.embedFont(StandardFonts.Helvetica);
  const p1 = doc.addPage(A4);
  p1.drawText('Link and form test', { x: 60, y: 760, size: 24, font: f });
  p1.drawText('Visit https://example.com/', { x: 60, y: 700, size: 14, font: f, color: rgb(0, 0, 0.8) });
  const link = doc.context.obj({
    Type: 'Annot', Subtype: 'Link', Rect: [60, 695, 260, 715], Border: [0, 0, 0],
    A: { Type: 'Action', S: 'URI', URI: PDFString.of('https://example.com/') },
  });
  p1.node.addAnnot(doc.context.register(link));
  const form = doc.getForm();
  p1.drawText('Name:', { x: 60, y: 640, size: 14, font: f });
  const tf = form.createTextField('name');
  tf.setText('Hong Gildong');
  tf.addToPage(p1, { x: 120, y: 630, width: 200, height: 24 });
  const cb = form.createCheckBox('agree');
  cb.addToPage(p1, { x: 120, y: 590, width: 18, height: 18 });
  cb.check();
  const p2 = doc.addPage(A4);
  p2.drawText('Second page', { x: 60, y: 760, size: 24, font: f });
  save('links-forms.pdf', await doc.save());
  expect.linksForms = { pages: 2, fields: ['name', 'agree'], text: 'Link and form test', uri: 'https://example.com/' };
}

writeFileSync(OUT + 'expect.json', JSON.stringify(expect, null, 2));
console.log('fixtures:', OUT, expect.korean.skipped ? '(한글 글꼴 없음 — 일부 생략)' : '');

// ─────────────────────────────────────────
function writeRawPdf(objs, { encryptObj, trailerExtra = '' } = {}) {
  const parts = ['%PDF-1.4\n%\xE2\xE3\xCF\xD3\n'];
  const chunks = [Buffer.from(parts[0], 'latin1')];
  let offset = chunks[0].length;
  const offsets = [];
  objs.forEach((o, i) => {
    const num = i + 1;
    let buf;
    if (typeof o === 'string') {
      buf = Buffer.from(`${num} 0 obj\n${o}\nendobj\n`, 'latin1');
    } else {
      let data = Buffer.from(o.stream, 'latin1');
      if (encryptObj && !o.plain) data = encryptObj(num, 0, data);
      buf = Buffer.concat([Buffer.from(`${num} 0 obj\n<< /Length ${data.length} >>\nstream\n`, 'latin1'), data, Buffer.from('\nendstream\nendobj\n', 'latin1')]);
    }
    offsets.push(offset);
    chunks.push(buf);
    offset += buf.length;
  });
  const xrefAt = offset;
  let xref = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) xref += `${String(off).padStart(10, '0')} 00000 n \n`;
  xref += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R ${trailerExtra} >>\nstartxref\n${xrefAt}\n%%EOF\n`;
  chunks.push(Buffer.from(xref, 'latin1'));
  return Buffer.concat(chunks);
}

function rc4(key, data) {
  const s = Array.from({ length: 256 }, (_, i) => i);
  let j = 0;
  for (let i = 0; i < 256; i++) { j = (j + s[i] + key[i % key.length]) & 255; [s[i], s[j]] = [s[j], s[i]]; }
  const out = Buffer.alloc(data.length);
  let i = 0; j = 0;
  for (let k = 0; k < data.length; k++) {
    i = (i + 1) & 255; j = (j + s[i]) & 255; [s[i], s[j]] = [s[j], s[i]];
    out[k] = data[k] ^ s[(s[i] + s[j]) & 255];
  }
  return out;
}

function makeEncryptedPdf(userPw, pageCount) {
  const PAD = Buffer.from('28BF4E5E4E758A4164004E56FFFA01082E2E00B6D0683E802F0CA9FE6453697A', 'hex');
  const padPw = (pw) => Buffer.concat([Buffer.from(pw, 'latin1'), PAD]).subarray(0, 32);
  const md5 = (...b) => createHash('md5').update(Buffer.concat(b)).digest();
  const ownerKey = md5(padPw('owner-secret')).subarray(0, 5);
  const O = rc4(ownerKey, padPw(userPw));
  const P = -4;
  const pBuf = Buffer.alloc(4); pBuf.writeInt32LE(P);
  const id = md5(Buffer.from('light-pdf-encrypted-fixture'));
  const key = md5(padPw(userPw), O, pBuf, id).subarray(0, 5);
  const U = rc4(key, PAD);
  const objKey = (num, gen) => {
    const b = Buffer.from([num & 255, (num >> 8) & 255, (num >> 16) & 255, gen & 255, (gen >> 8) & 255]);
    return md5(key, b).subarray(0, 10);
  };
  const encryptObj = (num, gen, data) => rc4(objKey(num, gen), data);

  // 1 Catalog, 2 Pages, 3 Font, 4 Encrypt, 5.. page/content 쌍
  const kids = [];
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    null,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Filter /Standard /V 1 /R 2 /O <${O.toString('hex')}> /U <${U.toString('hex')}> /P ${P} >>`,
  ];
  for (let i = 0; i < pageCount; i++) {
    const pageNum = objs.length + 1;
    const contentNum = pageNum + 1;
    kids.push(`${pageNum} 0 R`);
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentNum} 0 R >>`);
    objs.push({ stream: `BT /F1 36 Tf 72 700 Td (Secret page ${i + 1}) Tj ET` });
  }
  objs[1] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${pageCount} >>`;
  return writeRawPdf(objs, { encryptObj, trailerExtra: `/Encrypt 4 0 R /ID [<${id.toString('hex')}> <${id.toString('hex')}>]` });
}

function makeScanPng(w, h) {
  // 회색 종이 위에 글줄처럼 보이는 막대(글자 정보 없음)
  const raw = Buffer.alloc((w + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w + 1)] = 0;
    for (let x = 0; x < w; x++) {
      let v = 236 + ((x * 13 + y * 7) % 9);
      const line = Math.floor((y - 80) / 34);
      const inLine = y > 80 && (y - 80) % 34 < 14 && line < 22;
      const lineLen = 420 - ((line * 37) % 160);
      if (inLine && x > 60 && x < 60 + lineLen && ((x - 60) % 46) < 38) v = 70;
      raw[y * (w + 1) + 1 + x] = v;
    }
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 0; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]);
}

function makeNoisePng(w, h, rnd) {
  const raw = Buffer.alloc((w + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w + 1)] = 0;
    for (let x = 0; x < w; x++) raw[y * (w + 1) + 1 + x] = rnd() & 255;
  }
  return pngGray(w, h, raw);
}

function pngGray(w, h, raw) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]);
}

function crc32(buf) {
  let c = ~0;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1));
  }
  return ~c;
}
