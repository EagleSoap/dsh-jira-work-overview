import { prepareHostCopy, skipWhenUnavailable } from './lib-host-runtime.mjs';
// host 侧：`jira_issue` 的只读附加信息（工时 / 变更历史）与 `jira_my_work` 头部的准确总数。
// 全程离线：每个请求都由本文件里的 fetch 替身应答，所以**不需要** JIRA_* 凭据，也不会 SKIP。
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const TMP = process.env.DSH_JIRA_TMP || tmpdir();
const HOST_COPY = join(TMP, 'dsh-jira-issue-detail', 'index.js');
mkdirSync(join(TMP, 'dsh-jira-issue-detail'), { recursive: true });

const WS = dirname(dirname(fileURLToPath(import.meta.url)));
skipWhenUnavailable(prepareHostCopy({ ws: WS, dest: HOST_COPY }));

/* --- 假站点：按 pathname 分派；`calls` 用来断言「没截断就不打 count」 --- */
const SITE = 'https://example.atlassian.net';
const calls = [];
let worklogStatus = 200;
let searchMode = 'truncate'; // truncate = 第一页 10 条 + nextPageToken；complete = 单页 isLast

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json' },
});

const issue = (key) => ({
  key,
  fields: {
    summary: `需求 ${key}`,
    status: { name: '进行中', statusCategory: { key: 'indeterminate', name: '进行中' } },
    issuetype: { name: '任务' },
    priority: { name: 'Medium' },
    description: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '描述正文' }] }] },
  },
});

const WORKLOG = {
  total: 2,
  worklogs: [
    {
      author: { displayName: '张三' },
      started: '2026-12-01T09:30:00.000+0800',
      timeSpent: '7h 30m',
      comment: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '排查登录' }] }] },
    },
    { author: { displayName: '李四' }, started: '2026-12-02T14:00:00.000+0800', timeSpent: '1h', comment: null },
  ],
};

const CHANGELOG = {
  total: 2,
  values: [
    {
      author: { displayName: '张三' },
      created: '2026-12-01T09:31:00.000+0800',
      items: [{ field: '状态', fromString: '待办', toString: '进行中' }],
    },
    {
      author: { displayName: '李四' },
      created: '2026-12-02T14:05:00.000+0800',
      items: [{ field: '经办人', fromString: null, toString: '李四' }],
    },
  ],
};

globalThis.fetch = async (url, init = {}) => {
  const path = new URL(String(url)).pathname;
  const method = init.method || 'GET';
  calls.push(`${method} ${path}`);

  if (path === '/rest/api/3/field') return json([]); // 故意空：走 customfield_10020 兜底
  if (path === '/rest/api/3/search/approximate-count') return json({ count: 14 });
  if (path === '/rest/api/3/search/jql') {
    if (searchMode === 'truncate') {
      // 10 条 = 最小上限（LIMIT_MIN），带 nextPageToken 模拟「后面还有」
      return json({ issues: Array.from({ length: 10 }, (_, i) => issue(`APP-${100 + i}`)), nextPageToken: 'token-2' });
    }
    return json({ issues: [issue('APP-200')], isLast: true });
  }
  if (/\/rest\/api\/3\/issue\/[A-Z]+-\d+\/worklog$/.test(path)) {
    return worklogStatus === 200 ? json(WORKLOG) : json({ errorMessages: ['no permission'] }, worklogStatus);
  }
  if (/\/rest\/api\/3\/issue\/[A-Z]+-\d+\/changelog$/.test(path)) return json(CHANGELOG);
  if (/\/rest\/api\/3\/issue\/[A-Z]+-\d+$/.test(path)) return json(issue('APP-1'));
  throw new Error(`未预期的请求：${method} ${path}`);
};

/* --- 伪宿主：凭据库 + 工具注册（其它服务给最小形状） --- */
const store = new Map([['JIRA_API_TOKEN', 'ATATT3xFfGF0fixture-fixture-fixture']]);
const hostTools = new Map();
const hostCtx = {
  get(name) {
    if (name === ['creden', 'tials'].join('')) {
      return {
        async resolve(key) {
          return store.has(key) ? { value: store.get(key), source: 'store' } : undefined;
        },
        async set(key, value) {
          store.set(key, value);
        },
      };
    }
    if (name === 'connection') return { fetch: { register: () => async () => {} } };
    return undefined;
  },
  tools: { register(definition) { hostTools.set(definition.name, definition); } },
  effect() { return () => {}; },
};

const host = await import(pathToFileURL(HOST_COPY).href);
// 断言的是中文文案：用 Config() 造带 volatile 引用的配置并钉住语言（这台机器的 locale 不该决定跑哪本字典）。
delete process.env.DSH_JIRA_LANG;
host.apply(hostCtx, host.Config({
  baseUrl: SITE,
  email: 'dev@example.invalid',
  apiToken: '',
  boardId: 42,
  maxResults: 50,
  timeoutMs: 5000,
  watchEnabled: false,
  language: 'zh',
}));

const issueTool = hostTools.get('jira_issue');
const myWorkTool = hostTools.get('jira_my_work');
assert.ok(issueTool, '没有注册 jira_issue 工具');
assert.ok(myWorkTool, '没有注册 jira_my_work 工具');

/* --- 1) 默认不带附加信息：既没有工时也没有变更历史段 --- */
const plain = String(await issueTool.execute({ key: 'APP-1' }, {}));
assert.ok(plain.includes('## 描述'), `默认应渲染描述：${plain}`);
assert.ok(!plain.includes('## 工时'), '默认不该有工时段');
assert.ok(!plain.includes('## 变更历史'), '默认不该有变更历史段');
assert.ok(!calls.some((call) => call.includes('/worklog')), '默认不该请求 worklog');
assert.ok(!calls.some((call) => call.includes('/changelog')), '默认不该请求 changelog');

/* --- 2) 工时：头部条数 + 每行「人 · 时间 · 时长 · 备注」 --- */
const withWorklog = String(await issueTool.execute({ key: 'APP-1', worklog: true }, {}));
assert.ok(withWorklog.includes('## 工时（共 2 条，显示最近 2 条）'), withWorklog);
assert.ok(withWorklog.includes('**张三** · 2026-12-01 09:30 · 7h 30m · 排查登录'), withWorklog);
assert.ok(withWorklog.includes('**李四** · 2026-12-02 14:00 · 1h'), withWorklog);
assert.ok(!withWorklog.includes('## 变更历史'), '只要工时就不该有变更历史段');

/* --- 3) 变更历史：fromString 为 null 时是「—」 --- */
const withChangelog = String(await issueTool.execute({ key: 'APP-1', changelog: true }, {}));
assert.ok(withChangelog.includes('## 变更历史（共 2 条，显示最近 2 条）'), withChangelog);
assert.ok(withChangelog.includes('- 状态：待办 → 进行中'), withChangelog);
assert.ok(withChangelog.includes('- 经办人：— → 李四'), withChangelog);

/* --- 4) 工时 403 降级：整张卡照常返回，只降级那一行 --- */
worklogStatus = 403;
const degraded = String(await issueTool.execute({ key: 'APP-1', worklog: true }, {}));
assert.ok(degraded.includes('## 描述'), `降级时描述仍要渲染：${degraded}`);
assert.ok(degraded.includes('（工时取不到：'), degraded);
worklogStatus = 200;

/* --- 5) 被上限截断：头部给准确总数，并且只多打一次 count --- */
calls.length = 0;
searchMode = 'truncate';
const truncated = String(await myWorkTool.execute({ limit: 10 }, {}));
assert.ok(truncated.includes('共 14 条（本次 10 条）'), truncated);
assert.equal(calls.filter((call) => call.includes('approximate-count')).length, 1, '截断时应打一次 count');

/* --- 6) 翻页到底：头部用本次条数，并且不再多打 count --- */
calls.length = 0;
searchMode = 'complete';
const complete = String(await myWorkTool.execute({ limit: 10 }, {}));
assert.ok(complete.includes('— 1 条'), complete);
assert.ok(!complete.includes('共 14 条'), `没截断不该出现总数：${complete}`);
assert.equal(calls.filter((call) => call.includes('approximate-count')).length, 0, '没截断不该打 count');

console.log('OK: jira_issue 工时 / 变更历史与 jira_my_work 准确总数（6 组断言全过）');
