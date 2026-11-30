/**
 * 离线套件：面板「重新打开 / 从挂起恢复」时列表必须重拉。
 *
 * 用户报的现象（2026-11-30）：Mac 合盖一晚上、或把窗口藏起来很久再打开，面板里的任务
 * 列表始终是睡前那一份，只能手动点「刷新」；但新任务的推送、未读角标都正常（watch 长轮询
 * 还活着）。根因是列表只在「首次打开 / 显式操作 / watch 发现变化」时重拉，而 watch 的
 * 自动刷新还要求「之前已经有未读」（before > 0），清过角标后的第一条不会刷新列表。
 *
 * 这个套件用迷你 React + 假 transport 渲染真的 Entry / Panel，验证：
 *   A. 首次打开（没有数据）照常拉；
 *   B. 关闭 2 分钟后再打开 → 重拉，新任务出现在列表里；
 *   C. 关掉 5 秒后再打开（载荷还新）→ 不重拉；
 *   D. 窗口恢复可见（visibilitychange）且载荷旧了 → 重拉；载荷还新 → 不重拉；
 *   E. 面板开着、watch 从 0 条未读变成 1 条 → 重拉（before > 0 的旧门槛已去掉）。
 *
 * 用法：ELECTRON_RUN_AS_NODE=1 "$BIN" test/dsh-jira-resume.mjs
 */

import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname } from 'node:path';

const WS = dirname(dirname(fileURLToPath(import.meta.url)));

/* ----------------------------------------------------------- 迷你 React */

const hookStore = new Map();
let currentComponent = '';
let hookIndex = 0;

function flatten(list) {
  return list.flat(Infinity).filter((item) => item !== null && item !== undefined && item !== false && item !== true);
}

function createElement(type, props, ...children) {
  return { type, props: props ?? {}, children: flatten(children) };
}

function slot(index) {
  let list = hookStore.get(currentComponent);
  if (!list) {
    list = [];
    hookStore.set(currentComponent, list);
  }
  while (list.length <= index) list.push({});
  return list[index];
}

const React = {
  createElement,
  useState(initial) {
    const cell = slot(hookIndex++);
    if (cell.value === undefined) cell.value = typeof initial === 'function' ? initial() : initial;
    return [cell.value, (next) => { cell.value = typeof next === 'function' ? next(cell.value) : next; }];
  },
  useEffect(fn, deps) {
    const cell = slot(hookIndex++);
    const changed = cell.deps === undefined || !deps
      || deps.length !== cell.deps.length || deps.some((dep, i) => dep !== cell.deps[i]);
    if (!changed) return;
    cell.deps = deps;
    cell.cleanup?.();
    cell.cleanup = fn() ?? undefined;
  },
  useRef(initial) {
    const cell = slot(hookIndex++);
    if (cell.value === undefined) cell.value = { current: initial ?? null };
    return cell.value;
  },
};

function expand(element) {
  if (element === null || element === undefined || typeof element === 'boolean') return null;
  if (typeof element === 'string' || typeof element === 'number') return { type: '#text', props: {}, children: [], text: String(element) };
  if (typeof element.type === 'function') {
    const previous = currentComponent;
    const previousIndex = hookIndex;
    currentComponent = element.type.name || 'anonymous';
    hookIndex = 0;
    const rendered = element.type(element.props);
    currentComponent = previous;
    hookIndex = previousIndex;
    return expand(rendered);
  }
  return { ...element, children: flatten(element.children).map(expand).filter(Boolean) };
}

function collect(node, predicate) {
  const hits = [];
  const walk = (row) => {
    if (!row) return;
    if (row.type !== '#text' && predicate(row)) hits.push(row);
    for (const child of row.children ?? []) walk(child);
  };
  walk(node);
  return hits;
}

const virtualizerStub = (options) => {
  const count = Math.max(0, Number(options?.count) || 0);
  const size = 32;
  return {
    getTotalSize: () => count * size,
    getVirtualItems: () => Array.from({ length: count }, (_, index) => ({ index, key: index, start: index * size, size })),
    measureElement: () => undefined,
    scrollToIndex: () => undefined,
  };
};

/* ------------------------------------------------------------- 假 DOM */

const styleTags = [];
const visibilityHandlers = [];
const documentStub = {
  visibilityState: 'visible',
  head: { appendChild: (tag) => styleTags.push(tag) },
  body: {},
  activeElement: undefined,
  createElement: (tag) => ({
    tagName: tag, dataset: {}, style: {}, textContent: '',
    remove() { this.removed = true; },
  }),
  querySelector: (selector) => styleTags.find((tag) => selector.includes(tag.dataset.pluginCss)) ?? null,
  addEventListener(type, handler) {
    if (type === 'visibilitychange') visibilityHandlers.push(handler);
  },
  removeEventListener(type, handler) {
    if (type !== 'visibilitychange') return;
    const at = visibilityHandlers.indexOf(handler);
    if (at >= 0) visibilityHandlers.splice(at, 1);
  },
};
Object.defineProperty(globalThis, 'document', { value: documentStub, configurable: true });
Object.defineProperty(globalThis, 'navigator', { value: { language: 'zh-CN' }, configurable: true });

/* --------------------------------------------------- 假 transport / 数据 */

const watchState = { total: 0 };
const json = (payload, status = 200) => ({
  ok: status < 400,
  status,
  async json() { return payload; },
  async text() { return JSON.stringify(payload); },
});

const item = (key, status = 'Backlog', category = 'new') => ({
  key,
  project: 'APP',
  summary: `${key} summary`,
  status,
  category,
  type: 'Task',
  priority: 'High',
  priorityId: '2',
  priorityRank: 1,
  parent: '',
  parentKey: '',
  parentSummary: '',
  epicKey: '',
  epicSummary: '',
  due: '',
  overdue: false,
  updated: '2026-11-30',
  labels: [],
  sprintId: 30,
  sprint: 'Sprint 30',
  sprintState: 'active',
  sprintStart: '2026-11-01',
  sprintEnd: '2026-11-30',
  url: `https://example.atlassian.net/browse/${key}`,
});

const listPayload = (items) => ({
  ok: true,
  source: 'dsh-jira-work-overview',
  generatedAt: new Date().toISOString(),
  query: { scope: 'all', jql: '', search: '' },
  project: 'APP',
  projects: [{ name: 'APP', count: items.length }],
  limit: 0,
  hasMore: false,
  total: items.length,
  projectTotals: { APP: items.length },
  status: '',
  statusOptions: [...new Set(items.map((row) => row.status))],
  credentialSource: 'config',
  notes: [],
  sprint: null,
  watch: null,
  counts: { new: items.length, indeterminate: 0, done: 0, total: items.length },
  sprints: items.length
    ? [{
      id: 30,
      name: 'Sprint 30',
      state: 'active',
      start: '2026-11-01',
      end: '2026-11-30',
      active: true,
      keys: items.map((row) => row.key),
      counts: { new: items.length, indeterminate: 0, done: 0, total: items.length },
    }]
    : [],
  epics: [],
  items,
});

let fixtureItems = [item('APP-1')];

const loaded = [];
Object.defineProperty(globalThis, 'window', {
  value: {
    __ModuleLoader__: { load(spec) { loaded.push(spec); } },
    __DSH_TRANSPORT__: {
      async fetch(url, init) {
        const path = String(url).split('?')[0];
        const method = String(init?.method ?? 'GET').toUpperCase();
        if (path === '/api/jira-work-overview/state') {
          if (method === 'POST') {
            watchState.total = 0;
            return json({ ok: true, cleared: 1, watch: { counts: { new: 0, status: 0, closed: 0, total: 0 }, changes: [] } });
          }
          // 真宿主是长轮询（最长 25s），stub 也停一下，否则循环会把宏任务饿死。
          await new Promise((resolve) => setTimeout(resolve, 20));
          return json({
            ok: true,
            watch: {
              enabled: true,
              counts: { new: watchState.total, status: 0, closed: 0, total: watchState.total },
              changes: watchState.total ? [{ kind: 'new', key: 'APP-2', summary: 'APP-2 summary', status: 'Backlog' }] : [],
            },
            now: new Date().toISOString(),
          });
        }
        if (path === '/api/jira-work-overview/project-workspace') return json({ ok: true, mapping: {}, workspaces: {} });
        if (path === '/api/jira-work-overview/plan') return json({ ok: true, sessions: {} });
        return json({ ok: true });
      },
    },
    addEventListener() { /* focus / pageshow：这个套件只驱动 visibilitychange */ },
    removeEventListener() { /* 同上 */ },
  },
  configurable: true,
});

/* ------------------------------------------------------------- 迷你宿主 */

const calls = [];
const completed = [];
const sessionRows = { s1: { id: 's1', retainedBy: { mainView: 1 } } };
const slotRegistrations = [];
const effects = [];

const clientCtx = {
  get(name) {
    if (name === 'sessions') return { list: { getSnapshot: () => ({ byId: sessionRows }) } };
    if (name === 'remote.commands') {
      return {
        async execute(sessionId, line) {
          calls.push({ sessionId, line });
          completed.push(line);
          // 首屏（--preview）只回第一页：hasMore=true、total=null，跟 host 的口径一致。
          const payload = line.includes('--preview')
            ? { ...listPayload(fixtureItems), items: listPayload(fixtureItems).items.slice(0, 1), hasMore: true, total: null, preview: true }
            : listPayload(fixtureItems);
          return {
            ok: true,
            value: {
              commandId: 'jira',
              result: { kind: 'success', text: JSON.stringify(payload) },
            },
          };
        },
      };
    }
    return undefined;
  },
  effect(fn) {
    const off = fn();
    effects.push(off);
    return () => {};
  },
  slots: {
    inject(name, factory) { factory(); },
    register(options, component) { slotRegistrations.push({ options, component }); return () => {}; },
  },
};

await import(pathToFileURL(`${WS}/client.js`).href);
const spec = loaded[0];
if (!spec) throw new Error('client.js 没有调用 window.__ModuleLoader__.load');
const mod = spec.factory((name) => {
  if (name === 'react') return React;
  if (name === 'react-dom') return { createPortal: (node) => node };
  if (name === '@tanstack/react-virtual') return { useVirtualizer: virtualizerStub };
  return undefined;
});
mod.apply(clientCtx);

const entryComponent = slotRegistrations.find((row) => row.options.name === 'sidebar.footer.action').component;
const panelComponent = slotRegistrations.find((row) => row.options.name === 'shell.overlay').component;

let failed = 0;
const check = (ok, label, detail) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail === undefined ? '' : ` | ${detail}`}`);
  if (!ok) failed += 1;
};

function renderEntry() {
  currentComponent = 'Entry';
  hookIndex = 0;
  return expand(createElement(entryComponent, { wide: true }));
}

function renderPanel() {
  currentComponent = 'Panel';
  hookIndex = 0;
  return expand(createElement(panelComponent, {}));
}

const entryButton = () => collect(renderEntry(), (row) => row.type === 'button')[0];
const panelRows = () => collect(renderPanel(), (row) => String(row.props.className ?? '').split(' ')[0] === 'jmw-row');
const toggle = async () => {
  entryButton().props.onClick();
  await settle();
};

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
// 两阶段加载：首屏（--preview）之后还有一次全量，所以要等到「没有新命令、且都已返回」才算 settle。
async function settle() {
  let quiet = 0;
  for (let i = 0; i < 400; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 20));
    if (calls.length > 0 && completed.length === calls.length) {
      quiet += 1;
      if (quiet >= 2) return;
    } else {
      quiet = 0;
    }
  }
}

// 只数「全量」那一次：首屏是同一份数据的加速版，不算一次独立拉取。
const loadCalls = () => calls.filter((row) => !row.line.includes('--preview'));

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/* ------------------------------------------------ 假时钟（只挪 Date.now） */

const realNow = Date.now.bind(Date);
let clockOffset = 0;
Date.now = () => realNow() + clockOffset;

/* ------------------------------------------------------------- 断言 */

await wait(60); // watch 循环首轮建基线

// A. 首次打开（没有数据）→ 拉一次。
await toggle();
check(loadCalls().length === 1, 'A 首次打开、没有数据 → 拉取列表', `calls=${loadCalls().length}`);
check(String(calls[0]?.line ?? '').includes('--preview') && String(calls[0]?.line ?? '').includes('--limit=100'),
  'A 首屏先发 --preview --limit=100（1 页先画）', calls[0]?.line);
check(panelRows().length === 1, 'A 列表渲染出 1 行', `rows=${panelRows().length}`);

// B. 关闭 2 分钟、期间多了一条任务 → 重新打开必须重拉，并看到新任务。
await toggle(); // 关闭
check(loadCalls().length === 1, 'B 关闭面板本身不查询', `calls=${loadCalls().length}`);
fixtureItems = [...fixtureItems, item('APP-2')];
clockOffset += 2 * 60 * 1000;
await toggle(); // 打开
check(loadCalls().length === 2, 'B 关闭 2 分钟后再打开 → 重拉列表', `calls=${loadCalls().length}`);
check(panelRows().length === 2, 'B 重开后新任务出现在列表里', `rows=${panelRows().length}`);

// C. 关掉几秒再打开（载荷还新）→ 不重复查询。
await toggle(); // 关闭
clockOffset += 5 * 1000;
await toggle(); // 打开
check(loadCalls().length === 2, 'C 载荷还新时重开不重复查询', `calls=${loadCalls().length}`);

// D. 窗口恢复可见：载荷旧了 → 重拉；还新 → 不重拉。
const fireVisibility = async () => {
  documentStub.visibilityState = 'visible';
  for (const handler of [...visibilityHandlers]) handler();
  await wait(200); // 合并窗口
  await settle();
};
await fireVisibility();
check(loadCalls().length === 2, 'D 载荷还新时恢复可见不重拉', `calls=${loadCalls().length}`);
clockOffset += 2 * 60 * 1000;
await fireVisibility();
check(loadCalls().length === 3, 'D 载荷旧了、恢复可见 → 重拉', `calls=${loadCalls().length}`);

// E. 面板开着、watch 从 0 条未读变成 1 条 → 重拉（旧实现要求 before > 0，这里不会刷新）。
watchState.total = 1;
await wait(120);
await settle();
check(loadCalls().length === 4, 'E 清过角标后的第一条变化也刷新列表', `calls=${loadCalls().length}`);

for (const off of effects) { try { off?.(); } catch { /* ignore */ } }
console.log(failed === 0
  ? '\n=== resume：重新打开 / 从挂起恢复时列表必须重拉 —— 全部通过 ==='
  : `\n=== resume：${failed} 项失败 ===`);
process.exit(failed === 0 ? 0 : 1);
