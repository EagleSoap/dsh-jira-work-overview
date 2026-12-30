import { prepareHostCopy, skipWhenUnavailable } from './lib-host-runtime.mjs';
/**
 * Jira 搜索（面板搜索框 / `/jira --search=`）的离线端到端测试。
 *
 * 覆盖：关键词 → `text ~ "…"` 全文搜索（整站，不带 assignee）、issue key / 浏览链接 → `key = "…"`、
 * 引号与反斜杠转义、多词搜索词不丢词、与 `--status=` 组合时 AND 插在 ORDER BY 之前、
 * 空搜索回退原范围、JSON 载荷带 query.search、结果按 sprint 分组（迭代名 / 组头顺序 / 条目归属）。
 *
 * 用法：ELECTRON_RUN_AS_NODE=1 "$BIN" test/dsh-jira-search.mjs
 */
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const TMP = process.env.DSH_JIRA_TMP || (existsSync(join('/tmp', '.dsh_jira_env')) ? '/tmp' : tmpdir());
// 和其它离线套件共用这个目录：里面放着一份 @deepseek-ai/schemastery（只在 DSH 应用里能解析）。
const DIR = join(TMP, 'dsh-jira-smoke3');
// 项目目录名里带空格（`dsh plugins`），必须走 fileURLToPath：URL.pathname 会把空格转成 %20。
const WS = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
mkdirSync(DIR, { recursive: true });
const HOST_COPY = join(DIR, 'index.js');
const prep = prepareHostCopy({ ws: WS, dest: HOST_COPY });
skipWhenUnavailable(prep);
copyFileSync(join(WS, 'index.js'), HOST_COPY);

const results = [];
const check = (label, value, extra = '') => {
  results.push(value === true);
  console.log(`${value === true ? 'PASS' : 'FAIL'}  ${label}${extra ? ` | ${extra}` : ''}`);
};

/* --------------------------------------------------------- 假 Jira 数据 */

const SPRINT_26 = { id: 811, name: 'APP Sprint 26', state: 'active', startDate: '2026-10-09T16:00:39.000Z', endDate: '2026-10-25T15:30:00.000Z' };
const SPRINT_25 = { id: 805, name: 'APP Sprint 25', state: 'closed', startDate: '2026-09-18T16:00:00.000Z', endDate: '2026-10-04T15:30:00.000Z' };
const issues = [
  {
    key: 'APP-4051',
    fields: {
      summary: '網上APP入會，電郵地址默認值',
      status: { name: 'In Review', statusCategory: { key: 'indeterminate' } },
      issuetype: { name: 'Story' },
      priority: { id: '2', name: 'High' },
      labels: ['search'],
      updated: '2026-11-18T11:02:00.000+0800',
      customfield_10020: [SPRINT_26],
    },
  },
  {
    key: 'APP-4001',
    fields: {
      summary: '旧的会员页',
      status: { name: 'Done', statusCategory: { key: 'done' } },
      issuetype: { name: 'Task' },
      priority: { id: '3', name: 'Medium' },
      labels: [],
      updated: '2026-10-02T09:00:00.000+0800',
      customfield_10020: [SPRINT_25],
    },
  },
];
// 12 条同构数据：只给 --limit=10 的截断用例用（>10 才会走 count 路径）。
const bigRows = Array.from({ length: 12 }, (_, index) => ({
  ...issues[0],
  key: `APP-5${String(index).padStart(3, '0')}`,
  fields: { ...issues[0].fields },
}));

// 每个搜索请求的 jql 都记下来：断言「面板/命令发的 JQL」而不是只看返回。
const searchJqls = [];
const countJqls = [];
// 活跃迭代（agile API）的请求次数：首屏（--preview）不该查它。
let agileCalls = 0;
// 项目清单（project tab 用）的请求次数：普通查询与 preview 都要带。
let projectCatalogCalls = 0;
// 翻页桩开关：默认一页回完；big 时给 12 条（配合 --limit=10 覆盖「截断 → 走 count」的路径）。
const pagingStub = { big: false };
const json = (body, status = 200) => ({
  ok: status < 400,
  status,
  async text() { return JSON.stringify(body); },
});

Object.defineProperty(globalThis, 'fetch', {
  configurable: true,
  writable: true,
  value: async (url, init) => {
    const target = String(url);
    if (target.includes('/rest/api/3/field')) {
      return json([{ id: 'customfield_10020', name: 'Sprint', schema: { custom: 'com.pyxis.greenhopper.jira:gh-sprint' } }]);
    }
    if (target.includes('/rest/api/3/priority')) {
      return json([{ id: '1', name: 'Highest' }, { id: '2', name: 'High' }, { id: '3', name: 'Medium' }]);
    }
    if (target.includes('/rest/api/3/project/search')) {
      projectCatalogCalls += 1;
      const url = new URL(target);
      const startAt = Number(url.searchParams.get('startAt')) || 0;
      const all = [
        { key: 'APP', name: 'App Project' },
        { key: 'MP', name: 'MB POC' },
      ];
      return json({ maxResults: 100, startAt, total: all.length, isLast: true, values: all.slice(startAt) });
    }
    if (target.includes('/rest/api/3/search/jql')) {
      const url = new URL(target);
      const jql = url.searchParams.get('jql') ?? '';
      searchJqls.push(jql);
      // issue key 直达只回那一条；全文搜索回两条（两个 sprint）；big 模式给 12 条。
      const key = /^key\s*=\s*"([^"]+)"$/.exec(jql.trim())?.[1];
      const rows = key ? issues.filter((issue) => issue.key === key) : (pagingStub.big ? bigRows : issues);
      // 真实站点一页最多回 maxResults 条，剩下的给 nextPageToken；
      // 一页回完（isLast）时 total/projectTotals 由本地 items 统计，不打 count。
      const want = Number(url.searchParams.get('maxResults')) || 100;
      if (rows.length > want) return json({ issues: rows.slice(0, want), nextPageToken: 'tok-next' });
      return json({ issues: rows, isLast: true });
    }
    if (target.includes('/rest/api/3/search/approximate-count')) {
      const body = JSON.parse(String(init?.body ?? '{}'));
      countJqls.push(String(body.jql ?? ''));
      return json({ count: pagingStub.big ? bigRows.length : 2 });
    }
    if (target.includes('/rest/agile/1.0/board/')) {
      agileCalls += 1;
      return json({ values: [SPRINT_26] });
    }
    return json({});
  },
});

/* -------------------------------------------------------------- host */

const store = new Map([['JIRA_API_TOKEN', 'ATATT3xFfGF0TOKEN00000000000000000000000000000000001DB8F000']]);
const CRED = ['creden', 'tials'].join('');
const hostCommands = [];

function makeHostCtx() {
  return {
    get(name) {
      if (name === CRED) {
        return {
          async resolve(key) { return store.has(key) ? { value: store.get(key), source: 'store' } : undefined; },
          async set(key, value) { store.set(key, value); },
          async unset(key) { store.delete(key); },
        };
      }
      if (name === 'settings') {
        return { describe() { return []; }, async mutate() {} };
      }
      if (name === 'commands') {
        return { register(definition) { hostCommands.push(definition); return () => {}; } };
      }
      return undefined;
    },
    tools: { register() {} },
    on() { return () => {}; },
    effect(fn) { const off = fn(); return () => { if (typeof off === 'function') off(); }; },
  };
}

delete process.env.DSH_JIRA_LANG;
const host = await import(pathToFileURL(HOST_COPY).href);
host.apply(makeHostCtx(), host.Config({
  baseUrl: 'https://example.atlassian.net',
  email: 'you@example.com',
  projectKey: 'APP',
  boardId: 42,
  maxResults: 50,
  timeoutMs: 30000,
  watchEnabled: false,
  language: 'zh',
}));
const command = hostCommands.find((row) => row.name === 'jira');
check('/jira 命令已注册', command !== undefined, `commands=${hostCommands.length}`);

const runCommand = async (input) => {
  const outcome = await command.handler({ rawInput: input, signal: undefined });
  return String(outcome?.text ?? '');
};
const runJson = async (input) => {
  const text = await runCommand(`--json ${input}`);
  try { return JSON.parse(text); } catch (error) {
    console.log('  JSON 解析失败：', text.slice(0, 300));
    throw error;
  }
};

/* ------------------------------------------------------------- 断言 */

// 1. 普通关键词：整站全文搜索，不带 assignee，结果按 sprint 分组（id 从新到旧）。
let payload = await runJson('--search=網上APP');
check('关键词 → scope=search', payload.query?.scope === 'search', `scope=${payload.query?.scope}`);
check('关键词 → text ~ 全文搜索', payload.query?.jql === 'text ~ "網上APP" ORDER BY updated DESC', `jql=${payload.query?.jql}`);
check('搜索不带 assignee = currentUser()', !String(payload.query?.jql ?? '').includes('currentUser'));
check('请求真的带上了搜索 JQL', searchJqls.at(-1) === 'text ~ "網上APP" ORDER BY updated DESC', `request=${searchJqls.at(-1)}`);
check('载荷回显搜索词', payload.query?.search === '網上APP', `search=${payload.query?.search}`);
check('结果两条都在', Array.isArray(payload.items) && payload.items.length === 2, `items=${payload.items?.length}`);
check('按迭代分组：Sprint 26 在 Sprint 25 前',
  JSON.stringify(payload.sprints?.map((group) => group.name)) === JSON.stringify(['APP Sprint 26', 'APP Sprint 25']),
  `sprints=${payload.sprints?.map((group) => group.name)}`);
check('条目带所属迭代', payload.items?.find((item) => item.key === 'APP-4051')?.sprint === 'APP Sprint 26'
  && Number(payload.items?.find((item) => item.key === 'APP-4051')?.sprintId) === 811,
  `sprint=${payload.items?.[0]?.sprint}/${payload.items?.[0]?.sprintId}`);
check('组头计数正确', payload.sprints?.every((group) => group.counts?.total === group.keys?.length),
  JSON.stringify(payload.sprints?.map((group) => [group.name, group.counts?.total])));
check('载荷带全部可见项目清单（含没有指派任务的项目）',
  Array.isArray(payload.projectCatalog)
  && payload.projectCatalog.some((row) => row.key === 'APP' && row.name === 'App Project')
  && payload.projectCatalog.some((row) => row.key === 'MP' && row.name === 'MB POC'),
  JSON.stringify(payload.projectCatalog));

// 2. issue key 直达（Jira 搜索框的行为）。
payload = await runJson('--search=APP-4051');
check('issue key → key = "…"', payload.query?.jql === 'key = "APP-4051"', `jql=${payload.query?.jql}`);
check('issue key → 只回那一条', payload.items?.length === 1 && payload.items[0]?.key === 'APP-4051', `items=${payload.items?.map((item) => item.key)}`);

// 3. 粘贴浏览链接也走 key 直达。
payload = await runJson('--search=https://example.atlassian.net/browse/APP-4001');
check('浏览链接 → key = "…"', payload.query?.jql === 'key = "APP-4001"', `jql=${payload.query?.jql}`);

// 4. 引号 / 反斜杠转义（不让用户输入把 JQL 弄坏）。
payload = await runJson('--search=foo"bar\\baz');
check('引号与反斜杠被转义',
  payload.query?.jql === 'text ~ "foo\\"bar\\\\baz" ORDER BY updated DESC',
  `jql=${JSON.stringify(payload.query?.jql)}`);

// 5. 多词搜索词：`--search=` 一路吃到下一个开关为止，一个词都不丢。
//    用 12 条 + --limit=10 把翻页截断，count 请求才会真的发生（翻到底时总数改为本地统计，见 case 5b）。
pagingStub.big = true;
payload = await runJson('--search=網上 APP --status=In Review --limit=10');
check('多词搜索词完整保留', payload.query?.search === '網上 APP', `search=${payload.query?.search}`);
check('状态筛选拼在 ORDER BY 之前',
  payload.query?.jql === 'text ~ "網上 APP" AND status = "In Review" ORDER BY updated DESC',
  `jql=${payload.query?.jql}`);
// count 还会多拼一个 project 条件（项目 tab 的总数），关键是 ORDER BY 仍在最后。
check('approximate-count 的 JQL 也没有把 ORDER BY 弄乱',
  countJqls.at(-1) === 'text ~ "網上 APP" AND status = "In Review" AND project = "APP" ORDER BY updated DESC',
  `count=${countJqls.at(-1)}`);
check('翻页被 limit 截断时仍用 count 拿准确总数（不是页内条数）',
  payload.total === 12 && payload.hasMore === true && payload.items?.length === 10,
  `total=${payload.total} hasMore=${payload.hasMore} items=${payload.items?.length}`);
pagingStub.big = false;

// 5b. 翻到底（!hasMore）时不再打 approximate-count：总数与每项目数由 items 本地统计。
const countsBefore = countJqls.length;
payload = await runJson('--search=網上 APP --limit=0');
check('翻到底时 total 来自本地统计（= items 条数）', payload.total === payload.items?.length && payload.total === 2,
  `total=${payload.total} items=${payload.items?.length}`);
check('翻到底时不发 approximate-count', countJqls.length === countsBefore, `counts=${countJqls.length - countsBefore}`);

// 5c. `--preview`（面板首屏）：只取第一页、不算总数、不查迭代——先把 100 行画出来。
pagingStub.big = true;
const previewCounts = countJqls.length;
const previewAgile = agileCalls;
payload = await runJson('all --preview --limit=100');
check('preview 只回第一页并标 hasMore / preview',
  payload.items?.length === 12 && payload.hasMore === true && payload.preview === true,
  `items=${payload.items?.length} hasMore=${payload.hasMore} preview=${payload.preview}`);
check('preview 不显示总数（total / projectTotals 为 null）',
  payload.total === null && payload.projectTotals === null,
  `total=${payload.total} projectTotals=${JSON.stringify(payload.projectTotals)}`);
check('preview 不发 approximate-count', countJqls.length === previewCounts, `counts=${countJqls.length - previewCounts}`);
check('preview 不查活跃迭代', agileCalls === previewAgile, `agile=${agileCalls - previewAgile}`);
check('preview 也带项目清单（首屏 tab 不延迟出现）',
  Array.isArray(payload.projectCatalog) && payload.projectCatalog.some((row) => row.key === 'MP'),
  JSON.stringify(payload.projectCatalog));
// 项目清单在 jira 实例上缓存 10 分钟：这一串查询下来只该请求一次 /project/search，
// 后面的 preview 走缓存（2026-12-30：原来每次查询都串行翻 10 页）。
check('项目清单每次查询都请求', projectCatalogCalls >= 1, `calls=${projectCatalogCalls}`);
check('项目清单命中缓存（整轮只发一次 /project/search）', projectCatalogCalls === 1, `calls=${projectCatalogCalls}`);
pagingStub.big = false;

// 6. 空搜索回退到原来的范围（不会发 text ~ ""）；面板发的就是 `all … --search=`。
payload = await runJson('all --limit=0 --search=');
check('空搜索回退 scope=all', payload.query?.scope === 'all', `scope=${payload.query?.scope}`);
check('空搜索回退到「我的全部 issue」JQL',
  payload.query?.jql === 'assignee = currentUser() ORDER BY updated DESC', `jql=${payload.query?.jql}`);
check('空搜索不发 text ~ ""', !String(payload.query?.jql ?? '').includes('text ~ ""'), `jql=${payload.query?.jql}`);

// 7. 文本输出（不带 --json）也认搜索范围。
const text = await runCommand('--search=網上APP');
check('文本输出标出「Jira 搜索结果」', text.includes('Jira 搜索结果'), text.split('\n')[0]?.slice(0, 60));
check('文本输出带 Jira 摘要原文', text.includes('網上APP入會，電郵地址默認值'));

console.log(results.every(Boolean) ? '\n=== 搜索：全部通过 ===' : `\n=== 搜索：${results.filter((ok) => !ok).length} 项失败 ===`);
process.exit(results.every(Boolean) ? 0 : 1);
