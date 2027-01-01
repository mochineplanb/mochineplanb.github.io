// 노션 "랜딩페이지 링크" 표를 읽어서 index.html 에 버튼을 채우고 _site 폴더에 완성본을 만들어요.
// NOTION_TOKEN 이 없으면 마지막으로 저장한 links.json 을 써요.
import { readFile, writeFile, mkdir, cp } from 'node:fs/promises';

const SOURCE = process.env.NOTION_DATA_SOURCE || '44344372-9f60-8140-bd61-000bf57ec7b3';
const API = process.env.NOTION_API || 'https://api.notion.com';
const TOOLS = '출산·육아 도구함', ITEMS = '모찌네 육아템';
const ICONS = {
  '기능': 'i-tool', '계산기': 'i-calc', '달력': 'i-cal', '체크리스트': 'i-check',
  '정보': 'i-doc', '지원금': 'i-won', '프롬프트': 'i-prompt', '쇼핑': 'i-bag',
};

// 쿠팡은 GitHub 서버의 접속을 막아서(403) 짧은 coupa.ng 주소만으로는 사진을 알 수 없어요.
// 대신 coupa.ng 주소를 브라우저로 열었을 때 주소창에 나오는 긴 주소를 링크 칸에 적으면, 그 안에서 제품 사진과 수수료 링크를 꺼내요.
const host = (u, re) => { try { const x = new URL(u); return x.protocol === 'https:' && re.test(x.hostname) ? x.href : null; } catch { return null; } };
function coupang(raw, title) {
  const long = host(raw, /^partners\.coupangcdn\.com$/);
  if (long) {
    const q = new URL(long).searchParams;
    return { url: host(q.get('linkUrl'), /^link\.coupang\.com$/), image: host(q.get('productImage'), /\.coupangcdn\.com$/) };
  }
  const short = raw.match(/https:\/\/coupa\.ng\/\w+/)?.[0];
  if (!short) return { url: raw };
  console.log(`::warning::"${title}" 은 아직 쿠팡 사진이 연결되지 않아서 이름만 보여줘요.`);
  return { url: short };
}

async function fromNotion(token) {
  const rows = [];
  let cursor;
  do {
    const res = await fetch(`${API}/v1/data_sources/${SOURCE}/query`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Notion-Version': '2025-09-03', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sorts: [{ timestamp: 'created_time', direction: 'descending' }],
        page_size: 100, start_cursor: cursor,
      }),
    });
    if (!res.ok) throw new Error(`노션을 읽지 못했어요 (${res.status}): ${await res.text()}`);
    const data = await res.json();
    rows.push(...data.results);
    cursor = data.has_more ? data.next_cursor : undefined;
  } while (cursor);

  // 순서 숫자가 있는 것 먼저(작은 수부터), 나머지는 노션이 준 최신순 그대로
  const num = r => r.properties['순서'].number ?? Infinity;
  const byOrder = list => [...list].sort((a, b) => num(a) === num(b) ? 0 : num(a) - num(b));
  const up = r => r.properties['상위 항목']?.relation?.[0]?.id;
  const ids = new Set(rows.map(r => r.id));
  const name = r => r.properties['제목'].title.map(t => t.plain_text).join('').trim();

  const links = [];
  function add(row, place, group) {
    const p = row.properties, title = name(row);
    const { url, image } = coupang((p['링크'].url || '').trim(), title);
    const ok = /^https?:\/\//i.test(url ?? '') && URL.canParse(url);
    if (!title || !url || !ok || ![TOOLS, ITEMS].includes(place)) {
      console.log(`::warning::건너뛴 줄: "${title || '제목 없음'}" (제목, https 로 시작하는 링크, 위치를 확인해 주세요)`);
      return;
    }
    links.push({ title, url, place, ...(image && { image }), icon: p['아이콘'].select?.name ?? null, order: p['순서'].number, group });
  }

  // 위치와 노출은 맨 위 줄에서만 봐요. 하위 항목이 있으면 그 제목 아래 제품들로 묶고, 없으면 버튼 하나로 보여줘요
  for (const row of byOrder(rows.filter(r => !ids.has(up(r))))) {
    if (!row.properties['노출'].checkbox) continue;
    const place = row.properties['위치'].select?.name;
    const kids = byOrder(rows.filter(r => up(r) === row.id).reverse()); // 카드는 적은 순서대로
    if (!kids.length) add(row, place, null);
    else for (const kid of kids) add(kid, place, place === ITEMS ? name(row) || null : null);
  }
  return links;
}

const esc = s => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const card = ({ title, url, place, icon, image }) => `<a class="link" href="${esc(url)}"${place === ITEMS ? ' target="_blank" rel="noopener sponsored"' : ''}>
${image ? `<img src="${esc(image)}" alt="" onerror="this.remove()">` : `<span class="ico"><svg aria-hidden="true"><use href="#${ICONS[icon] ?? (place === ITEMS ? 'i-bag' : 'i-doc')}"/></svg></span>`}
<b>${esc(title)}</b>
<span class="go"><svg aria-hidden="true"><use href="#i-go"/></svg></span>
</a>`;

// 같은 제목 아래에 적은 제품(하위 항목)은 옆으로 넘기는 카드 한 줄로 만들어요
// 쿠팡은 위에 제품 사진, 아래에 노션 제목. 사진이 없는 네이버는 노션 제목만 크게 보여요
const top = l => l.image ? `<img src="${esc(l.image)}" alt="" loading="lazy" onerror="this.remove()">` : '';
const go = '<svg viewBox="0 0 18 18" aria-hidden="true"><use href="#i-go"/></svg>';
const shelf = (group, items) => `<div class="shelf">
<div class="top"><h3>${esc(group)}</h3>
<div class="arrows"><button type="button" aria-label="이전 제품">${go}</button><button type="button" aria-label="다음 제품">${go}</button></div></div>
<div class="row">
${items.map(l => `<a class="item" href="${esc(l.url)}" target="_blank" rel="noopener sponsored">${top(l)}<b>${esc(l.title)}</b></a>`).join('\n')}
</div>
</div>`;
const section = list => {
  const groups = new Map();
  for (const l of list) if (l.group) groups.set(l.group, [...(groups.get(l.group) ?? []), l]);
  return [...[...groups].map(([g, items]) => shelf(g, items)), ...list.filter(l => !l.group).map(card)];
};

const old = JSON.parse(await readFile('links.json', 'utf8'));
const token = process.env.NOTION_TOKEN;
const links = token ? await fromNotion(token) : old.links;
if (!token) console.log('::warning::NOTION_TOKEN 이 없어서 저장된 링크를 그대로 써요.');

let html = await readFile('index.html', 'utf8');
for (const [mark, place] of [['도구함', TOOLS], ['제품 링크', ITEMS]]) {
  const re = new RegExp(`<!-- ▼ ${mark}:.*?▼ -->`);
  if (!re.test(html)) throw new Error(`index.html 에서 "▼ ${mark}" 표시를 찾지 못했어요.`);
  html = html.replace(re, m => [m, ...section(links.filter(l => l.place === place))].join('\n'));
}
// 고지 문구: 네이버 쇼핑 커넥트 링크가 있으면 네이버 고지를 앞에 따로 적어요 (네이버만 있으면 네이버 것만)
const naver = l => /(^|\.)naver\.(me|com)$/.test(new URL(l.url).hostname);
const items = links.filter(l => l.place === ITEMS);
if (items.some(naver)) {
  const coupang = '<span class="say">이 페이지의 제품 링크는 쿠팡파트너스 활동의 일환으로, 구매 시 일정액의 수수료를 제공받습니다.</span>';
  if (!html.includes(coupang)) throw new Error('index.html 에서 쿠팡파트너스 고지 문구를 찾지 못했어요.');
  const own = '<span class="say">이 페이지의 네이버 링크는 네이버 쇼핑 커넥트 활동의 일환으로, 구매 시 일정액의 수수료를 제공받습니다.</span>';
  html = html.replace(coupang, own + (items.every(naver) ? '' : '\n' + coupang.replace('제품 링크는', '쿠팡 링크는')));
}
await mkdir('_site', { recursive: true });
await writeFile('_site/index.html', html);
// 미니 앱 페이지들. 새 페이지를 만들면 폴더 이름을 여기에 추가해요
for (const dir of ['birth-calculator', 'celebration-box']) await cp(dir, `_site/${dir}`, { recursive: true });

// 링크가 바뀌었거나 30일이 지났을 때만 저장해요. (60일 동안 저장이 없으면 GitHub 가 자동 실행을 꺼요)
const changed = JSON.stringify(links) !== JSON.stringify(old.links);
const stale = Date.now() - Date.parse(old.saved) > 30 * 864e5;
if (token && (changed || stale)) await writeFile('links.json', JSON.stringify({ saved: new Date().toISOString(), links }, null, 2) + '\n');
console.log(`버튼 ${links.length}개`, changed ? '(바뀜)' : '(그대로)');
