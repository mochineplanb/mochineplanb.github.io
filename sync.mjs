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

async function fromNotion(token) {
  const rows = [];
  let cursor;
  do {
    const res = await fetch(`${API}/v1/data_sources/${SOURCE}/query`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Notion-Version': '2025-09-03', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        filter: { property: '노출', checkbox: { equals: true } },
        sorts: [{ timestamp: 'created_time', direction: 'descending' }],
        page_size: 100, start_cursor: cursor,
      }),
    });
    if (!res.ok) throw new Error(`노션을 읽지 못했어요 (${res.status}): ${await res.text()}`);
    const data = await res.json();
    rows.push(...data.results);
    cursor = data.has_more ? data.next_cursor : undefined;
  } while (cursor);

  const links = [];
  for (const { properties: p } of rows) {
    const title = p['제목'].title.map(t => t.plain_text).join('').trim();
    const url = (p['링크'].url || '').trim();
    const place = p['위치'].select?.name;
    const ok = /^https?:\/\//i.test(url) && URL.canParse(url);
    if (!title || !ok || ![TOOLS, ITEMS].includes(place)) {
      console.log(`::warning::건너뛴 줄: "${title || '제목 없음'}" (제목, https 로 시작하는 링크, 위치를 확인해 주세요)`);
      continue;
    }
    links.push({ title, url, place, icon: p['아이콘'].select?.name ?? null, order: p['순서'].number });
  }
  // 순서 숫자가 있는 것 먼저(작은 수부터), 나머지는 최신순
  return links.sort((a, b) => (a.order ?? Infinity) === (b.order ?? Infinity) ? 0 : (a.order ?? Infinity) - (b.order ?? Infinity));
}

const esc = s => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const card = ({ title, url, place, icon }) => `<a class="link" href="${esc(url)}"${place === ITEMS ? ' target="_blank" rel="noopener sponsored"' : ''}>
<span class="ico"><svg aria-hidden="true"><use href="#${ICONS[icon] ?? (place === ITEMS ? 'i-bag' : 'i-doc')}"/></svg></span>
<b>${esc(title)}</b>
<span class="go"><svg aria-hidden="true"><use href="#i-go"/></svg></span>
</a>`;

const old = JSON.parse(await readFile('links.json', 'utf8'));
const token = process.env.NOTION_TOKEN;
const links = token ? await fromNotion(token) : old.links;
if (!token) console.log('::warning::NOTION_TOKEN 이 없어서 저장된 링크를 그대로 써요.');

let html = await readFile('index.html', 'utf8');
for (const [mark, place] of [['도구함', TOOLS], ['제품 링크', ITEMS]]) {
  const re = new RegExp(`<!-- ▼ ${mark}:.*?▼ -->`);
  if (!re.test(html)) throw new Error(`index.html 에서 "▼ ${mark}" 표시를 찾지 못했어요.`);
  html = html.replace(re, m => [m, ...links.filter(l => l.place === place).map(card)].join('\n'));
}
await mkdir('_site', { recursive: true });
await writeFile('_site/index.html', html);
await cp('birth-calculator', '_site/birth-calculator', { recursive: true });

// 링크가 바뀌었거나 30일이 지났을 때만 저장해요. (60일 동안 저장이 없으면 GitHub 가 자동 실행을 꺼요)
const changed = JSON.stringify(links) !== JSON.stringify(old.links);
const stale = Date.now() - Date.parse(old.saved) > 30 * 864e5;
if (token && (changed || stale)) await writeFile('links.json', JSON.stringify({ saved: new Date().toISOString(), links }, null, 2) + '\n');
console.log(`버튼 ${links.length}개`, changed ? '(바뀜)' : '(그대로)');
