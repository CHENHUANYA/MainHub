const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

function loadOperatorPage() {
  const context = {
    window: {
      AlarmApp: {
        esc: (value) => String(value)
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;'),
      },
    },
    document: { addEventListener: () => {} },
  };
  context.globalThis = context;
  const audit = fs.readFileSync(path.join(__dirname, '../../static/js/modules/audit.js'), 'utf8');
  vm.runInNewContext(audit, context, { filename: 'audit.js' });
  const source = fs.readFileSync(path.join(__dirname, '../../static/js/pages/operator.js'), 'utf8');
  vm.runInNewContext(source, context, { filename: 'operator.js' });
  return context;
}

test('long operator suggestions keep the complete text and can be collapsed', () => {
  const page = loadOperatorPage();
  const fullText = `${'Complete maintenance guidance. '.repeat(30)}FINAL STEP`;

  const html = page.renderSuggestionSection('建議處置', fullText, 'primary');

  assert.match(html, /<details class="suggestion-details" open>/);
  assert.match(html, /FINAL STEP/);
  assert.doesNotMatch(html, /FINAL STEP\.\.\./);
  assert.equal(page.fullSuggestionText(fullText).endsWith('FINAL STEP'), true);
});

test('short operator suggestions render fully without an expand control', () => {
  const page = loadOperatorPage();
  const html = page.renderSuggestionSection('建議處置', 'Check the cable and restart.', 'primary');

  assert.doesNotMatch(html, /<details/);
  assert.match(html, /Check the cable and restart\./);
});

test('operator report uses the assigned line even if the field is changed', () => {
  const page = loadOperatorPage();
  const fields = {
    issueManual: { value: '808d' },
    issueMachine: { value: 'CNC-01' },
    issueLine: { value: 'LINE-B' },
    issueAlarmCode: { value: '' },
    issueDescription: { value: 'Spindle alarm' },
    issueSeverity: { value: 'medium' },
  };
  page.window.AlarmApp = {
    currentUser: () => ({ role: 'operator', line_scope: ['LINE-A'] }),
    currentUserId: () => 'operator01',
    $: (id) => fields[id],
    getState: () => '',
  };

  assert.equal(page.operatorAssignedLine(), 'LINE-A');
  assert.equal(page.readOperatorPayload(false).line_id, 'LINE-A');
});

test('operator history and linked order use Chinese labels while preserving recorded notes', () => {
  const page = loadOperatorPage();
  page.window.AlarmApp.getState = () => ({});
  const issue = {
    work_order_id: 'WO-1',
    operator_notes: [{ created_by: 'supervisor01', note: '[Supervisor rework] 取消' }],
    issue_history: [{ action: 'work_order_linked', user_id: 'operator01',
      from_status: 'open', to_status: 'assigned',
      changes: [{ field: 'work_order_id', from: '', to: 'WO-1' }] }],
  };

  const notes = page.renderOperatorNotes(issue);
  const history = page.renderOperatorIssueHistory(issue);
  const linked = page.renderOperatorLinkedWorkOrder(issue);
  assert.match(notes, /\[主管退回重工\] 取消/);
  assert.match(history, /連結工單/);
  assert.match(history, /未處理 → 已指派/);
  assert.doesNotMatch(history, /work_order_linked/);
  assert.match(linked, /關聯工單/);
  assert.doesNotMatch(linked, /Linked work order/);
});
