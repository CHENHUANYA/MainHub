const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

test('recent activity shows only actual setting field changes', () => {
  const target = { innerHTML: '' };
  const state = new Map();
  const app = {
    $: (id) => id === 'adminAuditList' ? target : null,
    esc: (value) => String(value),
    setState: (key, value) => state.set(key, value),
  };
  const context = {
    window: { AlarmApp: app },
    document: { addEventListener() {} },
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../../static/js/pages/admin.js'), 'utf8'), context);
  context.renderAdminAudit(
    [{ action: 'delete', doc_id: 'text-1', time: '2026-10-06T21:52:23+08:00' }],
    [{ user_id: 'admin01', created_at: '2026-10-06T13:18:31+08:00', changes: [
      { field: 'allow_operator_reopen', from: false, to: true },
    ] }],
  );
  assert.match(target.innerHTML, /刪除知識庫文件/);
  assert.match(target.innerHTML, /系統/);
  assert.doesNotMatch(target.innerHTML, />delete</);
  assert.match(target.innerHTML, /系統設定變更/);
  assert.match(target.innerHTML, /允許 Operator 重開：否 → 是/);
  assert.doesNotMatch(target.innerHTML, /預設手冊/);
});
