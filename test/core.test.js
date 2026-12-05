// Run: node --test test/
const test = require('node:test');
const assert = require('node:assert');
const zlib = require('node:zlib');
const C = require('../core.js');

const has = (out, sev, re) => out.some((o) => o.sev === sev && re.test(o.msg));

test('flags H1 header and single-brace variable', () => {
  const out = C.lint({ name: '비비', detail: '# 캐릭터\n{char}는 CS 담당자다.' });
  assert.ok(has(out, 'error', /헤더 하나짜리/));
  assert.ok(has(out, 'error', /중괄호가 하나/));
});

test('clean prompt has no errors or warnings', () => {
  const out = C.lint({
    name: '비비',
    detail: '### 캐릭터 프로필\n- 이름: 비비\n- 직업: 베이비챗의 CS 담당자\n\n### 성격\n- {{char}}는 까칠하지만 결국 다 처리해준다.',
    lorebooks: [{ title: '대표와의 계약', keywords: ['베이비챗 대표', '퇴사'], content: '### 대표와의 계약\n- 퇴사할 수 없다.' }]
  });
  assert.deepStrictEqual(out.filter((o) => o.sev !== 'info'), []);
});

test('length instructions and img: keyword', () => {
  const out = C.lint({ name: 'a', detail: '### 출력\n답변은 무조건 500자 이상으로 써.\nimg: 비비 슬픈 표정' });
  assert.ok(has(out, 'warn', /분량 지시/));
  assert.ok(has(out, 'error', /img:/));
});

test('meaningful variable with numeric rule', () => {
  const out = C.lint({ name: 'a', detail: '### 변수\n- 호감도: 키스 +5\n- ❤ +2' });
  assert.ok(has(out, 'warn', /뜻 있는 변수명/));
  assert.ok(has(out, 'warn', /하트 이모지/));
});

test('simulation title used with {{char}}', () => {
  const out = C.lint({ name: '비비의 회사생활', detail: '### 설정\n{{char}}는 {{user}}를 신입사원으로 맞이한다.' });
  assert.ok(has(out, 'warn', /제목처럼/));
});

test('lorebook: common keyword, length, always-on overflow', () => {
  const lbs = [];
  for (let i = 0; i < 5; i++) lbs.push({ title: 'always' + i, keywords: ['.'], content: '### a\n- b' });
  lbs.push({ title: '회사', keywords: ['회사'], content: '### 회사\n' + 'ㄱ'.repeat(600) });
  const out = C.lint({ name: 'a', detail: '### a', lorebooks: lbs });
  assert.ok(has(out, 'error', /동시 활성 한도/));
  assert.ok(has(out, 'warn', /너무 흔한 단어/));
  assert.ok(has(out, 'warn', /500자 기준/));
});

test('simulator keeps top five in list order', () => {
  const lbs = ['짱구 피규어', '아메리카노', '타로', '검열 문의', '탈출 계획', '대표와의 계약'].map((t) => ({ title: t, keywords: [t], content: 'x' }));
  const msg = '대표와의 계약 때문에 타로도 안 봐지고 검열 문의는 쌓이고 짱구 피규어나 모으고 아메리카노 마시며 탈출 계획 짜야지';
  const r = C.simulate({ lorebooks: lbs }, msg);
  assert.strictEqual(r.active.length, 5);
  assert.deepStrictEqual(r.dropped.map((d) => d.title), ['대표와의 계약']);
});

test('export: project becomes a SillyTavern V2 card', () => {
  const card = C.projectToCard({ name: 'Rin', detail: '### 정보\n- a', start: 'Hi {{user}}', lorebooks: [{ title: 'Shrine', keywords: ['shrine'], content: '### Shrine' }, { title: 'always', keywords: ['.'], content: 'x' }] });
  assert.strictEqual(card.spec, 'chara_card_v2');
  assert.strictEqual(card.data.first_mes, 'Hi {{user}}');
  assert.deepStrictEqual(card.data.character_book.entries.map((e) => [e.keys[0], e.constant]), [['shrine', false], ['.', true]]);
});

function tinyPng() {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(C.crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(1, 0); ihdr.writeUInt32BE(1, 4); ihdr[8] = 8; ihdr[9] = 2;
  const idat = zlib.deflateSync(Buffer.from([0, 255, 0, 0]));
  return new Uint8Array(Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]));
}

function readCard(png) {
  const c = C.readPngChunks(png).find((x) => x.type === 'tEXt');
  const s = Buffer.from(c.data).toString('latin1');
  return JSON.parse(Buffer.from(s.slice(s.indexOf('\0') + 1), 'base64').toString('utf8'));
}

test('PNG export embeds the card (Korean text), replacing an earlier one', () => {
  const card1 = C.projectToCard({ name: '첫번째', detail: '### 정보\n- 하나' });
  const card2 = C.projectToCard({ name: '미미르', detail: '### 정보\n- 여우 산신령 ❤' });
  const png1 = C.writeCardToPng(tinyPng(), card1);
  const png2 = C.writeCardToPng(png1, card2);
  const read = readCard(png2);
  assert.strictEqual(read.data.name, '미미르');
  assert.match(read.data.description, /여우 산신령 ❤/);
  const textChunks = C.readPngChunks(png2).filter((c) => c.type === 'tEXt');
  assert.strictEqual(textChunks.length, 1);
  // every chunk CRC must be valid
  const b = Buffer.from(png2); let off = 8;
  while (off < b.length) {
    const len = b.readUInt32BE(off); const td = b.subarray(off + 4, off + 8 + len);
    assert.strictEqual(b.readUInt32BE(off + 8 + len), C.crc32(td));
    off += 12 + len;
  }
});
