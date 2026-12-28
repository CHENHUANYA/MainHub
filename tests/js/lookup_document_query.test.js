const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

test('blank lookup shows a required-input message without sending a request', async () => {
  const nodes = new Map();
  const node = (id) => {
    if (!nodes.has(id)) nodes.set(id, {
      value: '', textContent: '', focused: false,
      focus() { this.focused = true; },
      classList: { values: new Set(), add(value) { this.values.add(value); }, remove(value) { this.values.delete(value); } },
    });
    return nodes.get(id);
  };
  let requests = 0;
  const context = {
    window: { AlarmApp: { $: node, resetLookupPanels() {} } },
    fetch: async () => { requests += 1; },
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../../static/js/modules/lookup.js'), 'utf8'), context);

  await context.window.AlarmApp.doSearch();
  assert.equal(requests, 0);
  assert.equal(node('errorTitle').textContent, '請輸入查詢內容');
  assert.equal(node('errorMsg').textContent, '請輸入警報代碼或問題描述。');
  assert.equal(node('errorBox').classList.values.has('show'), true);
  assert.equal(node('searchInput').focused, true);
});

test('an empty document result cannot offer or submit answer feedback', () => {
  const feedbackRow = {
    hidden: false,
    classList: { toggle(_name, hidden) { feedbackRow.hidden = hidden; } },
  };
  const nodes = new Map();
  const node = (id) => {
    if (!nodes.has(id)) nodes.set(id, {
      textContent: '', innerHTML: '',
      classList: { add() {} },
      parentElement: { querySelectorAll: () => [] },
      querySelector: () => id === 'resultCard' ? feedbackRow : null,
    });
    return nodes.get(id);
  };
  let posts = 0;
  const app = {
    $: node, getState: () => '',
    apiJson: async () => { posts += 1; },
  };
  const context = {
    window: { AlarmApp: app },
    document: { getElementById: () => null },
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../../static/js/modules/lookup.js'), 'utf8'), context);

  context.renderDocumentResults('missing manual text', [], true);
  app.sendFeedback('good');
  assert.equal(feedbackRow.hidden, true);
  assert.equal(posts, 0);
});

test('machine identifier uses retrieval results without inventing an alarm number', async () => {
  const nodes = new Map();
  const node = (id) => {
    if (!nodes.has(id)) nodes.set(id, {
      textContent: '', innerHTML: '', disabled: false,
      classList: { add() {}, remove() {} },
      parentElement: { querySelectorAll: () => [] },
    });
    return nodes.get(id);
  };
  const state = new Map([['lookupManual', '808d']]);
  const paths = [];
  const app = {
    RAG_BASE: '', $: node, getState: (key) => state.get(key), setState: (key, value) => state.set(key, value),
    resetLookupPanels() {}, showTimer() {}, saveAlarmHistoryEntry() {},
    esc: (value) => String(value).replaceAll('<', '&lt;'),
    parseJsonResponse: async (response) => response.json(),
  };
  const context = {
    window: { AlarmApp: app },
    document: { querySelectorAll: () => [], getElementById: () => null },
    fetch: async (url) => {
      paths.push(url);
      return { json: async () => ({ ready: true, results: [{ title: '工單 123', text: '機台 TEST-PG-LINE-A-01 的維修紀錄' }] }) };
    },
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../../static/js/modules/lookup.js'), 'utf8'), context);
  await app.doSearch('TEST-PG-LINE-A-01', '808d');
  assert.equal(paths.length, 1);
  assert.match(paths[0], /\/v1\/808d\/retrieve\?/);
  assert.equal(node('resCode').textContent, 'TEST-PG-LINE-A-01');
  assert.match(node('resBody').innerHTML, /機台 TEST-PG-LINE-A-01/);
  assert.doesNotMatch(node('resBody').innerHTML, /Alarm 01/);
});

test('an empty collection shows no results instead of a service failure', async () => {
  const nodes = new Map();
  const node = (id) => {
    if (!nodes.has(id)) nodes.set(id, {
      textContent: '', innerHTML: '', disabled: false,
      classList: { add() {}, remove() {} },
      parentElement: { querySelectorAll: () => [] },
    });
    return nodes.get(id);
  };
  const app = {
    RAG_BASE: '', $: node, getState: () => '808d', setState() {},
    resetLookupPanels() {}, showTimer() {}, saveAlarmHistoryEntry() {},
    esc: String, parseJsonResponse: async (response) => response.json(),
  };
  const context = {
    window: { AlarmApp: app },
    document: { querySelectorAll: () => [], getElementById: () => null },
    fetch: async () => ({ json: async () => ({ ready: false, empty: true, results: [] }) }),
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../../static/js/modules/lookup.js'), 'utf8'), context);
  await app.doSearch('TEST-PG-LINE-A-01', '808d');
  assert.equal(node('resTitle').textContent, '此手冊尚無可查詢資料');
  assert.match(node('resBody').innerHTML, /請先匯入手冊或經審核的維修知識/);
  assert.equal(node('errorMsg').textContent, '');
});
