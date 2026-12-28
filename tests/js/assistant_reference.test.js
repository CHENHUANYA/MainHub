const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

test('reference filtering keeps its source count and explains an empty match', () => {
  const classList = () => ({
    hidden: false,
    toggle(name, hidden) {
      if (name === 'ref-hidden') this.hidden = hidden;
    },
  });
  const rows = [
    { textContent: 'Emergency Stop 緊急停止', classList: classList() },
    { textContent: 'NC not ready 控制器未就緒', classList: classList() },
  ];
  const search = { value: 'Emergency Stop' };
  const count = { textContent: '' };
  const empty = { classList: classList() };
  const document = {
    addEventListener() {},
    getElementById(id) { return { refSearch: search, refCount: count, refNoResults: empty }[id]; },
    querySelectorAll(selector) {
      assert.equal(selector, '#refTable tbody tr:not(#refNoResults)');
      return rows;
    },
  };
  const context = { window: {}, document };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../../static/js/pages/assistant.js'), 'utf8'), context);

  context.window.filterRefTable();
  assert.equal(count.textContent, '顯示 1 / 2 筆');
  assert.equal(empty.classList.hidden, true);
  assert.equal(rows[0].classList.hidden, false);

  search.value = '__no_match__';
  context.window.filterRefTable();
  assert.equal(count.textContent, '顯示 0 / 2 筆');
  assert.equal(empty.classList.hidden, false);
  assert.equal(rows.every((row) => row.classList.hidden), true);
});
