/* 캐챗 린트 — core logic (lint rules, lorebook simulator, SillyTavern card conversion, PNG text chunks).
 * Runs in the browser (window.CharchatCore) and in Node (module.exports) for tests.
 * MIT License. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CharchatCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------- constants ---------- */

  const LOREBOOK_ACTIVE_LIMIT = 5;
  const LOREBOOK_CHAR_LIMIT = 500;

  // Words that show up in almost every chat; as lorebook keywords they fire constantly.
  const COMMON_WORDS = [
    '회사', '대표', '커피', '집', '학교', '친구', '사랑', '오늘', '내일', '어제', '밥', '물', '눈', '손', '말',
    '사람', '시간', '나', '너', '우리', '키스', '웃음', '엄마', '아빠', '방', '문', '돈', '일', '술', '옷',
    '침대', '전화', '얼굴', '마음', '생각', '좋아', '싫어', '안녕', '네', '응', '그래', '여자', '남자'
  ];

  // Variable names the model tends to "interpret" instead of counting (narrative-engine drift).
  const MEANINGFUL_VARS = [
    '호감도', '애정도', '친밀도', '신뢰도', '침식도', '타락도', '여성화', '변이도', '음란도', '발정도', '복종도', '집착도', '광기'
  ];
  const HEART_RE = /[❤♥💕💗💖💘💓💞]/u;

  const SEV_ORDER = { error: 0, warn: 1, info: 2 };

  /* ---------- helpers ---------- */

  function lines(text) { return String(text || '').split(/\r?\n/); }

  function push(out, sev, where, line, msg, fix) {
    out.push({ sev, where, line: line || 0, msg, fix: fix || '' });
  }

  function headerLevel(line) {
    const m = /^(#{1,6})(\s*)(\S.*)?$/.exec(line);
    if (!m) return null;
    return { level: m[1].length, spaced: m[2].length > 0, title: (m[3] || '').trim() };
  }

  function stripFences(text) {
    // ignore fenced code blocks for most rules
    return String(text || '').replace(/```[\s\S]*?```/g, (m) => m.replace(/[^\n]/g, ' '));
  }

  function countEmoji(text) {
    const m = String(text || '').match(/\p{Extended_Pictographic}/gu);
    return m ? m.length : 0;
  }

  function isPunctOrEmoji(kw) {
    return /^[\p{P}\p{S}\p{Extended_Pictographic}\s]+$/u.test(kw);
  }

  /* ---------- shared text rules ---------- */

  function textRules(out, where, text, opts) {
    const src = stripFences(text);
    const ls = lines(src);
    ls.forEach((ln, i) => {
      const n = i + 1;
      if (/(^|[^{])\{(char|user)\}(?!\})/i.test(ln)) {
        push(out, 'error', where, n, '`{char}` / `{user}` 처럼 중괄호가 하나뿐이면 변수로 인식되지 않습니다.', '`{{char}}`, `{{user}}` 로 고치세요.');
      }
      const m2 = /\{\{\s*(char|user)\s*\}\}/i.exec(ln);
      if (m2 && m2[0] !== '{{char}}' && m2[0] !== '{{user}}') {
        push(out, 'warn', where, n, '변수 `' + m2[0] + '` 의 대소문자나 공백이 표준과 다릅니다.', '`{{char}}`, `{{user}}` 로 정확히 쓰세요.');
      }
      if (/<\s*(USER|BOT|user|bot)\s*>/.test(ln)) {
        push(out, 'warn', where, n, '`<USER>` / `<BOT>` 은 다른 플랫폼의 옛 변수입니다.', '`{{user}}`, `{{char}}` 로 바꾸세요.');
      }
      if (/\bimg\s*:/i.test(ln)) {
        push(out, 'error', where, n, '`img:` 키워드로 이미지 출력을 유도하면 오류가 날 수 있습니다. 바베챗은 `img:[slug]` 를 자체적으로 씁니다.', '이 줄을 지우고 이미지 설명만 남기세요.');
      }
      if (/(\d{3,}\s*자\s*(이상|넘게|이상으로))|(\d+|세|네|다섯)\s*문단\s*(이상|으로)|무조건\s*길게|최대한\s*길게/.test(ln)) {
        push(out, 'warn', where, n, '분량 지시는 플랫폼 기본 지침과 충돌합니다. 바베챗은 이미 답변 길이를 보장합니다.', '분량 대신 "동작·표정·시선을 구체적으로 묘사"처럼 묘사의 깊이를 지시하세요.');
      }
      if (/\[\s*상황\s*:|속마음\s*:\s*\(|대사\s*:\s*["“]/.test(ln)) {
        push(out, 'info', where, n, '고정 출력 형식(`[상황: ]`, `대사: " "`, `속마음: ( )`)은 이미지·상태창 지침과 부딪혀 깨지기 쉽습니다.', '꼭 필요하면 형식 지시를 한두 줄로 짧게 유지하세요.');
      }
      if (/<\/?[A-Za-z_][\w-]*(\s[^<>]*)?>/.test(ln) && !/<\s*(USER|BOT|user|bot)\s*>/.test(ln) && !/<br\s*\/?>/i.test(ln)) {
        push(out, 'warn', where, n, 'XML 태그(`<...>`)가 있습니다. 바베챗 내부 프롬프트도 XML 태그로 구역을 나누므로 구조가 섞일 수 있습니다.', '마크다운 헤더(`###`)와 목록(`-`)으로 바꾸세요.');
      }
      if (/https?:\/\/\S+\.(png|jpe?g|webp|gif)/i.test(ln) && opts && opts.hasInternalImageMention) {
        push(out, 'warn', where, n, '외부 이미지 URL과 내부 이미지 언급이 함께 있습니다. 두 방식을 섞으면 이미지 출력이 실패할 수 있습니다.', '내부 이미지(업로드)와 외부 이미지(URL) 중 하나만 쓰세요.');
      }
      if (/이미지/.test(ln) && /출력\s*(금지|하지\s*마|하지\s*말)/.test(ln)) {
        push(out, 'info', where, n, '"출력 금지"라고 적어도 모델은 그 이미지를 후보로 봅니다.', '쓰지 않을 이미지는 아예 지우세요.');
      }
    });

    // variables the narrator will reinterpret
    ls.forEach((ln, i) => {
      const n = i + 1;
      const word = MEANINGFUL_VARS.find((w) => ln.includes(w));
      const numeric = /[+\-±]\s*\d|\d+\s*%|\d+\s*(증가|감소|상승|하락)|:\s*\d/.test(ln);
      if (word && numeric) {
        push(out, 'warn', where, n, '`' + word + '` 같은 뜻 있는 변수명은 모델이 규칙보다 "서사적 당위성"으로 해석해 수치를 멋대로 올립니다.', '뜻 없는 변수명(예: `속맴`)을 쓰고, 본문에 변수명 출력을 금지하세요. 수치 규칙 대신 큰 상한과 턴당 최대 증감폭을 주세요.');
      } else if (HEART_RE.test(ln) && numeric) {
        push(out, 'warn', where, n, '하트 이모지를 수치 변수로 쓰면 모델이 호감도로 읽고 증감 규칙을 무시하기 쉽습니다.', '의미가 약한 기호나 뜻 없는 단어로 바꾸세요.');
      }
      if (/%/.test(ln) && /(최대|max)\s*[:=]?\s*\d{3,}/i.test(ln)) {
        push(out, 'info', where, n, '같은 변수에 %와 큰 정수 최대값이 함께 보입니다. 모델이 퍼센트로 계산할 수 있습니다.', '단위를 하나로 통일하세요.');
      }
    });

    const em = countEmoji(src);
    const len = src.replace(/\s/g, '').length;
    if (len > 200 && em / len > 0.02) {
      push(out, 'info', where, 0, '이모지 비중이 높습니다 (' + em + '개). 줄임말·이모지로 토큰을 아끼면 모델이 지시를 덜 안정적으로 해석합니다.', '정보는 평범한 문장과 목록으로 쓰세요.');
    }

    const t = String(text || '').trim();
    if (/^[\[{]/.test(t) && (t.match(/"\s*:\s*/g) || []).length >= 3) {
      push(out, 'warn', where, 1, 'JSON 형식으로 보입니다. JSON은 토큰 효율이 낮고 모델별 편차가 큽니다.', '마크다운으로 바꾸세요.');
    }
  }

  function headerRules(out, where, text, kind) {
    // kind: 'detail' | 'lorebook' | 'persona' | 'note'
    const ls = lines(stripFences(text));
    let firstHeader = null;
    let sawH3 = false;
    ls.forEach((ln, i) => {
      const h = headerLevel(ln);
      if (!h) return;
      const n = i + 1;
      if (!firstHeader) firstHeader = { h, n };
      if (h.level >= 3) sawH3 = true;
      if (h.level === 1) {
        push(out, 'error', where, n, '`#` 헤더 하나짜리는 바베챗 내부 구조(`##` 최상위)보다 위로 올라가 프롬프트가 캐릭터 채팅 밖의 별도 지시로 읽힐 수 있습니다.', '`###` 부터 시작하세요.');
      } else if (h.level === 2) {
        if (kind === 'persona') {
          if (!sawH3) push(out, 'warn', where, n, '페르소나는 내 프로필(`###`)이 먼저 와야 합니다. `##` 는 AI에게 내리는 명령에만 쓰세요.', '프로필을 `###` 로 맨 위에 두세요.');
        } else {
          push(out, 'warn', where, n, '`##` 는 바베챗 내부 헤더(`## ... Profile`, `## Additional Information`)와 같은 단계입니다.', '`###` 부터 쓰세요.');
        }
      }
      if (!h.spaced && h.title) {
        push(out, 'info', where, n, '`#` 뒤에 띄어쓰기가 없습니다. 마크다운 헤더로 인식되지 않을 수 있습니다.', '`### 제목` 처럼 한 칸 띄우세요.');
      }
    });
    if (kind === 'lorebook' && firstHeader === null && String(text || '').trim().length > 0) {
      push(out, 'info', where, 0, '헤더가 없습니다. 로어북 제목은 저장되지 않고 내용만 들어갑니다.', '내용 첫 줄에 `### 로어북 제목` 을 직접 적으세요.');
    }
  }

  /* ---------- main lint ---------- */

  function lint(project) {
    const p = normalizeProject(project);
    const out = [];
    const all = [p.detail, p.start, p.persona, p.lorebooks.map((l) => l.content).join('\n')].join('\n');
    const hasInternalImageMention = /내부\s*이미지|업로드(한|된)?\s*이미지/.test(all);
    const usesChar = /\{\{char\}\}/.test(all);

    // name
    const name = p.name.trim();
    if (!name) {
      push(out, 'info', '캐릭터 이름', 0, '캐릭터 이름이 비어 있습니다. `{{char}}` 는 이 이름으로 바뀝니다.');
    } else if (usesChar && (/\s/.test(name) || /의\s|생활|일상|시뮬|학원|회사|이야기/.test(name) || name.length > 8)) {
      push(out, 'warn', '캐릭터 이름', 0, '이름 "' + name + '" 이 인물 이름이 아니라 제목처럼 보입니다. `{{char}}` 가 "' + name + '는 ..." 처럼 바뀌어 어색해집니다.', '여러 인물이 나오는 시뮬레이션이면 `{{char}}` 대신 행동 주체의 이름을 직접 쓰세요.');
    }

    // detail
    if (p.detail.trim()) {
      headerRules(out, '상세정보', p.detail, 'detail');
      textRules(out, '상세정보', p.detail, { hasInternalImageMention });
    } else {
      push(out, 'info', '상세정보', 0, '상세정보가 비어 있습니다.');
    }

    // start / persona / note
    if (p.start.trim()) textRules(out, '시작 상황', p.start, { hasInternalImageMention });
    if (p.persona.trim()) {
      headerRules(out, '페르소나', p.persona, 'persona');
      textRules(out, '페르소나', p.persona, { hasInternalImageMention });
    }

    // lorebooks
    const kwOwners = new Map();
    let alwaysOn = 0;
    p.lorebooks.forEach((lb, idx) => {
      const where = '로어북 ' + (idx + 1) + (lb.title ? ' · ' + lb.title : '');
      if (!lb.keywords.length) push(out, 'warn', where, 0, '키워드가 없어서 이 로어북은 호출되지 않습니다.');
      let isAlways = false;
      lb.keywords.forEach((kw) => {
        if (isPunctOrEmoji(kw)) {
          isAlways = true;
        } else if (COMMON_WORDS.includes(kw)) {
          push(out, 'warn', where, 0, '키워드 "' + kw + '" 는 너무 흔한 단어라 거의 매 턴 호출되어 다른 로어북 자리(최대 5개)를 차지합니다.', '"베이비챗 대표"처럼 구체적인 고유 명칭으로 바꾸세요.');
        } else if ([...kw].length === 1) {
          push(out, 'warn', where, 0, '키워드 "' + kw + '" 는 한 글자라 다른 단어 안에서도 걸립니다.', '두 글자 이상의 고유한 단어를 쓰세요.');
        }
        const k = kw.toLowerCase();
        if (!kwOwners.has(k)) kwOwners.set(k, []);
        kwOwners.get(k).push(idx + 1);
      });
      if (isAlways) alwaysOn++;
      const len = [...lb.content].length;
      if (len > LOREBOOK_CHAR_LIMIT) {
        push(out, 'warn', where, 0, '내용이 ' + len + '자입니다. 바베챗 로어북 한 칸은 ' + LOREBOOK_CHAR_LIMIT + '자 기준입니다.', '나누거나 줄이세요.');
      }
      if (lb.content.trim()) {
        headerRules(out, where, lb.content, 'lorebook');
        textRules(out, where, lb.content, { hasInternalImageMention });
      } else {
        push(out, 'warn', where, 0, '내용이 비어 있습니다.');
      }
    });
    kwOwners.forEach((owners, kw) => {
      if (owners.length > 1) {
        push(out, 'info', '로어북', 0, '키워드 "' + kw + '" 가 로어북 ' + owners.join(', ') + '번에 함께 있습니다. 한 번에 여러 칸이 호출됩니다.');
      }
    });
    if (alwaysOn >= LOREBOOK_ACTIVE_LIMIT) {
      push(out, 'error', '로어북', 0, '문장부호·이모지 키워드로 항상 켜지는 로어북이 ' + alwaysOn + '개입니다. 동시 활성 한도 5개를 다 차지해서 다른 로어북이 절대 호출되지 않습니다.', '상시 로어북을 4개 이하로 줄이세요.');
    } else if (alwaysOn > 0) {
      push(out, 'info', '로어북', 0, '항상 켜지는 로어북이 ' + alwaysOn + '개입니다. 나머지 로어북은 매 턴 ' + (LOREBOOK_ACTIVE_LIMIT - alwaysOn) + '자리만 나눠 씁니다.');
    }
    if (p.lorebooks.length > LOREBOOK_ACTIVE_LIMIT) {
      push(out, 'info', '로어북', 0, '로어북이 ' + p.lorebooks.length + '개입니다. 한 번에 위에서부터 5개만 반영되므로 핵심 설정을 목록 위쪽에 두세요.');
    }

    out.sort((a, b) => SEV_ORDER[a.sev] - SEV_ORDER[b.sev]);
    return out;
  }

  /* ---------- lorebook simulator ---------- */

  function simulate(project, text, opts) {
    const p = normalizeProject(project);
    const useTitle = !!(opts && opts.titleCounts);
    const hay = String(text || '').toLowerCase();
    const hits = [];
    p.lorebooks.forEach((lb, idx) => {
      const keys = lb.keywords.slice();
      if (useTitle && lb.title) keys.push(lb.title);
      const matched = keys.filter((k) => k && hay.includes(k.toLowerCase()));
      if (matched.length) hits.push({ index: idx, title: lb.title || '(제목 없음)', matched });
    });
    return {
      active: hits.slice(0, LOREBOOK_ACTIVE_LIMIT),
      dropped: hits.slice(LOREBOOK_ACTIVE_LIMIT)
    };
  }

  /* ---------- project model ---------- */

  function normalizeProject(p) {
    p = p || {};
    return {
      name: String(p.name || ''),
      detail: String(p.detail || ''),
      start: String(p.start || ''),
      persona: String(p.persona || ''),
      lorebooks: (p.lorebooks || []).map((l) => ({
        title: String(l.title || ''),
        keywords: (Array.isArray(l.keywords) ? l.keywords : String(l.keywords || '').split(','))
          .map((s) => String(s).trim()).filter(Boolean),
        content: String(l.content || '')
      }))
    };
  }

  /* ---------- header demotion (for imports) ---------- */

  function demoteHeaders(text, minLevel) {
    const ls = lines(text);
    let min = 7;
    ls.forEach((ln) => { const h = headerLevel(ln); if (h && h.spaced) min = Math.min(min, h.level); });
    if (min === 7 || min >= minLevel) return text;
    const shift = minLevel - min;
    return ls.map((ln) => {
      const h = headerLevel(ln);
      if (!h || !h.spaced) return ln;
      return '#'.repeat(Math.min(6, h.level + shift)) + ' ' + h.title;
    }).join('\n');
  }

  function fixMacros(text) {
    return String(text || '')
      .replace(/<\s*(USER|user)\s*>/g, '{{user}}')
      .replace(/<\s*(BOT|bot)\s*>/g, '{{char}}')
      .replace(/\{\{\s*user\s*\}\}/gi, '{{user}}')
      .replace(/\{\{\s*char\s*\}\}/gi, '{{char}}');
  }

  /* ---------- SillyTavern card <-> project ---------- */

  function cardToProject(card) {
    const d = (card && card.data) ? card.data : (card || {});
    const parts = [];
    const sec = (title, body) => {
      body = fixMacros(body).trim();
      if (body) parts.push('### ' + title + '\n' + demoteHeaders(body, 4));
    };
    sec('캐릭터 정보', d.description);
    sec('성격', d.personality);
    sec('상황', d.scenario);
    if (d.system_prompt) sec('출력 지시', d.system_prompt);
    if (d.mes_example) {
      const ex = fixMacros(d.mes_example).replace(/<START>/gi, '').trim();
      if (ex) parts.push('### 대화 예시\n' + ex);
    }
    const book = d.character_book || {};
    const entries = (book.entries || []).slice();
    entries.sort((a, b) => (b.priority || 0) - (a.priority || 0) || (a.insertion_order || 0) - (b.insertion_order || 0));
    const lorebooks = entries.map((e) => {
      const title = e.name || e.comment || (e.keys && e.keys[0]) || '';
      let content = demoteHeaders(fixMacros(e.content || ''), 3).trim();
      if (title && !/^#{3,}\s/.test(content)) content = '### ' + title + '\n' + content;
      const keys = (e.keys || []).concat(e.secondary_keys || []).map(String);
      return { title, keywords: e.constant ? (keys.length ? keys : ['.']) : keys, content, disabled: e.enabled === false };
    });
    return {
      name: d.name || '',
      detail: parts.join('\n\n'),
      start: fixMacros(d.first_mes || ''),
      persona: '',
      lorebooks
    };
  }

  function projectToCard(project) {
    const p = normalizeProject(project);
    return {
      spec: 'chara_card_v2',
      spec_version: '2.0',
      data: {
        name: p.name,
        description: p.detail,
        personality: '',
        scenario: '',
        first_mes: p.start,
        mes_example: '',
        creator_notes: 'Converted with charchat-lint',
        system_prompt: '',
        post_history_instructions: '',
        alternate_greetings: [],
        tags: [],
        creator: '',
        character_version: '',
        extensions: {},
        character_book: {
          name: p.name ? p.name + ' lorebook' : 'lorebook',
          extensions: {},
          entries: p.lorebooks.map((l, i) => ({
            id: i,
            keys: l.keywords,
            secondary_keys: [],
            content: l.content,
            comment: l.title,
            name: l.title,
            enabled: true,
            insertion_order: i,
            priority: p.lorebooks.length - i,
            case_sensitive: false,
            selective: false,
            constant: l.keywords.length > 0 && l.keywords.every(isPunctOrEmoji),
            position: 'before_char',
            extensions: {}
          }))
        }
      }
    };
  }

  /* ---------- base64 / UTF-8 ---------- */

  function utf8ToB64(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }
  function b64ToUtf8(b64) {
    const bin = atob(b64.trim());
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  /* ---------- PNG tEXt chunks ---------- */

  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();
  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  const PNG_SIG = [137, 80, 78, 71, 13, 10, 26, 10];

  function readPngChunks(buf) {
    const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    for (let i = 0; i < 8; i++) if (b[i] !== PNG_SIG[i]) throw new Error('PNG 파일이 아닙니다.');
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const chunks = [];
    let off = 8;
    while (off + 8 <= b.length) {
      const len = dv.getUint32(off);
      const type = String.fromCharCode(b[off + 4], b[off + 5], b[off + 6], b[off + 7]);
      chunks.push({ type, data: b.subarray(off + 8, off + 8 + len) });
      off += 12 + len;
      if (type === 'IEND') break;
    }
    return chunks;
  }

  function readCardFromPng(buf) {
    const texts = {};
    readPngChunks(buf).forEach((c) => {
      if (c.type !== 'tEXt') return;
      const z = c.data.indexOf(0);
      if (z < 0) return;
      const key = String.fromCharCode.apply(null, c.data.subarray(0, z));
      let val = '';
      const rest = c.data.subarray(z + 1);
      for (let i = 0; i < rest.length; i++) val += String.fromCharCode(rest[i]);
      texts[key] = val;
    });
    const raw = texts.ccv3 || texts.chara;
    if (!raw) throw new Error('이 PNG에는 캐릭터 카드 정보(chara / ccv3)가 없습니다.');
    return JSON.parse(b64ToUtf8(raw));
  }

  function writeCardToPng(buf, card) {
    const keyOf = (c) => { const z = c.data.indexOf(0); return z < 0 ? '' : String.fromCharCode.apply(null, c.data.subarray(0, z)); };
    const chunks = readPngChunks(buf).filter((c) => !(c.type === 'tEXt' && (keyOf(c) === 'chara' || keyOf(c) === 'ccv3')));
    const payload = utf8ToB64(JSON.stringify(card));
    const key = 'chara';
    const data = new Uint8Array(key.length + 1 + payload.length);
    for (let i = 0; i < key.length; i++) data[i] = key.charCodeAt(i);
    data[key.length] = 0;
    for (let i = 0; i < payload.length; i++) data[key.length + 1 + i] = payload.charCodeAt(i);
    const textChunk = { type: 'tEXt', data };
    const iend = chunks.findIndex((c) => c.type === 'IEND');
    chunks.splice(iend < 0 ? chunks.length : iend, 0, textChunk);
    let total = 8;
    chunks.forEach((c) => { total += 12 + c.data.length; });
    const out = new Uint8Array(total);
    out.set(PNG_SIG, 0);
    const dv = new DataView(out.buffer);
    let off = 8;
    chunks.forEach((c) => {
      dv.setUint32(off, c.data.length);
      const typeBytes = new Uint8Array([c.type.charCodeAt(0), c.type.charCodeAt(1), c.type.charCodeAt(2), c.type.charCodeAt(3)]);
      out.set(typeBytes, off + 4);
      out.set(c.data, off + 8);
      const crcIn = new Uint8Array(4 + c.data.length);
      crcIn.set(typeBytes, 0);
      crcIn.set(c.data, 4);
      dv.setUint32(off + 8 + c.data.length, crc32(crcIn));
      off += 12 + c.data.length;
    });
    return out;
  }

  /* ---------- BabeChat paste text ---------- */

  function toPasteText(project) {
    const p = normalizeProject(project);
    const blocks = [];
    blocks.push('【캐릭터 이름】\n' + p.name);
    blocks.push('【상세정보】\n' + p.detail);
    if (p.start.trim()) blocks.push('【시작 상황】\n' + p.start);
    p.lorebooks.forEach((l, i) => {
      blocks.push('【로어북 ' + (i + 1) + '】 제목: ' + l.title + '\n키워드: ' + l.keywords.join(', ') + '\n' + l.content);
    });
    return blocks.join('\n\n────────\n\n');
  }

  return {
    LOREBOOK_ACTIVE_LIMIT, LOREBOOK_CHAR_LIMIT, COMMON_WORDS, MEANINGFUL_VARS,
    lint, simulate, normalizeProject, demoteHeaders, fixMacros,
    cardToProject, projectToCard, readCardFromPng, writeCardToPng, readPngChunks, crc32,
    utf8ToB64, b64ToUtf8, toPasteText
  };
});
