const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function classList() {
  const values = new Set();
  return {
    add: (value) => values.add(value),
    remove: (value) => values.delete(value),
    contains: (value) => values.has(value),
  };
}

function loadSupervisorPage({ orders = [], issues = [], mergedEvents = [] } = {}) {
  const state = new Map([
    ['supervisorOrders', orders],
    ['supervisorIssues', issues],
  ]);
  const closeButton = { focused: false, focus() { this.focused = true; } };
  const scroll = { scrollTop: 99 };
  const modal = {
    classList: classList(),
    querySelector: (selector) => (selector === '.close-x' ? closeButton : scroll),
  };
  const elements = {
    svReviewModal: modal,
    svReviewModalTitle: { textContent: '' },
    svReviewModalSubtitle: { textContent: '' },
    svReviewSummary: { innerHTML: '' },
    svReviewRecords: { innerHTML: '' },
    svReviewTimeline: { innerHTML: '' },
    svReviewActions: { innerHTML: '', classList: classList() },
    svAuditReview: { innerHTML: '' },
    svAuditMoreRow: { hidden: true },
    svReworkForm: { classList: classList(), scrollIntoView() {} },
    svReworkNote: { value: '', focus() {} },
    svReworkError: { textContent: '' },
    svReworkSubmit: { disabled: false, textContent: '' },
    svReworkCancel: { disabled: false },
  };
  const trigger = { focused: false, focus() { this.focused = true; } };
  const app = {
    $: (id) => elements[id] || null,
    esc: escapeHtml,
    getState: (key) => state.get(key),
    setState: (key, value) => state.set(key, value),
  };
  const document = {
    activeElement: trigger,
    addEventListener: () => {},
    contains: (element) => element === trigger,
    querySelector: () => null,
    querySelectorAll: () => [],
  };
  const window = {
    AlarmApp: app,
    AlarmAudit: { mergeEvents: () => mergedEvents },
    prompt: () => { throw new Error('Native dialogs must not be used'); },
    addEventListener: () => {},
    location: { hash: '' },
    history: { replaceState: () => {} },
  };
  const context = {
    Blob,
    URL,
    document,
    window,
  };
  context.globalThis = context;
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../../static/js/modules/audit.js'), 'utf8'), context);
  window.AlarmAudit.mergeEvents = () => mergedEvents;
  const source = fs.readFileSync(path.join(__dirname, '../../static/js/pages/supervisor.js'), 'utf8');
  vm.runInNewContext(source, context, { filename: 'supervisor.js' });
  return { app, closeButton, context, elements, modal, scroll, state, trigger, window };
}

test('supervisor review duration handles minutes, hours, and invalid ranges', () => {
  const { context } = loadSupervisorPage();

  assert.equal(context.supervisorReviewDuration('2026-08-14T08:00:00Z', '2026-08-14T08:42:00Z'), '42 分鐘');
  assert.equal(context.supervisorReviewDuration('2026-08-14T08:00:00Z', '2026-08-14T10:05:00Z'), '2 小時 5 分鐘');
  assert.equal(context.supervisorReviewDuration('invalid', '2026-08-14T10:05:00Z'), '-');
  assert.equal(context.supervisorReviewDuration('2026-08-14T10:05:00Z', '2026-08-14T08:00:00Z'), '-');
});

test('supervisor audit can reveal events older than the latest twelve', () => {
  const issue_history = Array.from({ length: 13 }, (_, index) => ({
    action: 'create', user_id: 'system', created_at: `2026-10-07T${String(index).padStart(2, '0')}:00:00Z`,
  }));
  const { context, elements } = loadSupervisorPage({ issues: [{ issue_id: 'ISS-1', issue_history }] });
  context.renderSupervisorAudit();
  assert.equal((elements.svAuditReview.innerHTML.match(/class="audit-event"/g) || []).length, 12);
  assert.equal(elements.svAuditMoreRow.hidden, false);
  context.showMoreSupervisorAudit();
  assert.equal((elements.svAuditReview.innerHTML.match(/class="audit-event"/g) || []).length, 13);
  assert.equal(elements.svAuditMoreRow.hidden, true);
});

test('supervisor CSV treats spreadsheet formulas as text', () => {
  const { context } = loadSupervisorPage();
  assert.equal(context.supervisorCsvCell('=1+1'), '"\'=1+1"');
  assert.equal(context.supervisorCsvCell('  @SUM(1)'), '"\'  @SUM(1)"');
  assert.equal(context.supervisorCsvCell('LINE-A'), '"LINE-A"');
});

test('supervisor CSV exports only the currently filtered work orders', async () => {
  const { app, context } = loadSupervisorPage({ issues: [
    { issue_id: 'ISS-1', line_id: 'LINE-A' },
    { issue_id: 'ISS-2', line_id: 'LINE-B' },
  ] });
  app.setState('supervisorVisibleOrders', [{
    id: '28579833', issue_id: 'ISS-1', status: 'assigned', priority: 'medium',
    machine_id: 'TEST-PG-LINE-A-01', created_at: '2026-10-07T00:00:00Z',
  }]);
  let csvBlob;
  context.URL = { createObjectURL(blob) { csvBlob = blob; return 'blob:test'; }, revokeObjectURL() {} };
  context.document.createElement = () => ({ click() {} });
  context.exportSupervisorCsv();
  const csv = await csvBlob.text();
  assert.equal(csv.split('\n').length, 2);
  assert.match(csv, /28579833.*medium.*TEST-PG-LINE-A-01.*LINE-A/);
  assert.doesNotMatch(csv, /ISS-2|LINE-B/);
});

test('supervisor risk age converts milliseconds to hours before checking overdue', () => {
  const { context } = loadSupervisorPage();
  const order = { status: 'assigned', created_at: '2026-10-06T20:43:35+08:00' };
  const firstCheck = Date.parse('2026-10-07T08:54:00Z');
  assert.equal(context.supervisorAgeHours(order.created_at, firstCheck), 20.2);
  assert.equal(context.isSupervisorOrderOverdue(order, firstCheck), false);

  const exactlyOneDay = Date.parse(order.created_at) + 24 * 3_600_000;
  assert.equal(context.isSupervisorOrderOverdue(order, exactlyOneDay), false);
  assert.equal(context.isSupervisorOrderOverdue(order, exactlyOneDay + 1), true);

  const laterCheck = Date.parse('2026-10-08T13:00:00Z');
  assert.equal(context.isSupervisorOrderOverdue(order, laterCheck), true);
});

test('supervisor displays localized priority and system actor', () => {
  const { context } = loadSupervisorPage();
  assert.match(context.supervisorPriorityOptions('medium'), /value="medium" selected>中<\/option>/);
  assert.equal(context.supervisorActorLabel('system'), '系統');
});

test('bulk update uses an in-page confirmation and only writes after confirmation', async () => {
  const { app, context, elements, state, trigger } = loadSupervisorPage();
  const requests = [];
  const confirmModal = { classList: classList() };
  const cancel = { disabled: false, focused: false, focus() { this.focused = true; } };
  const submit = { disabled: false, textContent: '確認更新' };
  Object.assign(elements, {
    svBulkAssignee: { value: '' },
    svBulkPriority: { value: 'high' },
    svBulkStatus: { value: '' },
    svBulkConfirmModal: confirmModal,
    svBulkConfirmText: { textContent: '' },
    svBulkConfirmCancel: cancel,
    svBulkConfirmSubmit: submit,
    svResult: {},
    svResponsibilityResult: {},
  });
  state.set('supervisorVisibleOrders', [{ id: '28579833', status: 'assigned' }]);
  app.setResultMessage = (element, className, message) => {
    element.className = className;
    element.textContent = message;
  };
  app.apiJson = async (url, options) => {
    requests.push({ url, options });
    return { status: 'ok' };
  };
  vm.runInNewContext('loadSupervisorConsole = async () => {}', context);

  context.bulkUpdateSupervisorOrders();
  assert.equal(confirmModal.classList.contains('show'), true);
  assert.equal(cancel.focused, true);
  assert.match(elements.svBulkConfirmText.textContent, /1 張工單/);
  assert.match(elements.svBulkConfirmText.textContent, /優先級：高/);
  assert.equal(requests.length, 0);

  context.closeSupervisorBulkConfirm();
  assert.equal(confirmModal.classList.contains('show'), false);
  assert.equal(trigger.focused, true);
  assert.equal(requests.length, 0);

  context.bulkUpdateSupervisorOrders();
  await context.confirmSupervisorBulkUpdate();
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, '/work-orders/28579833');
  assert.equal(JSON.parse(requests[0].options.body).priority, 'high');
  assert.equal(confirmModal.classList.contains('show'), false);
  assert.match(elements.svResponsibilityResult.textContent, /1 張已更新/);
});

test('supervisor review chooses the in-progress event and escapes field values', () => {
  const { app, context } = loadSupervisorPage();
  const order = {
    created_at: '2026-08-14T07:00:00Z',
    work_order_history: [
      { to_status: 'assigned', created_at: '2026-08-14T07:30:00Z' },
      { to_status: 'in_progress', created_at: '2026-08-14T08:00:00Z' },
    ],
  };

  assert.equal(context.supervisorReviewStartTime(order), '2026-08-14T08:00:00Z');
  const html = context.supervisorReviewField(app, '問題', '<img src=x onerror=alert(1)>', true);
  assert.match(html, /sv-review-field wide/);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.doesNotMatch(html, /<img/);
});

test('supervisor review timeline renders newest events first and escapes audit content', () => {
  const mergedEvents = [
    { action: 'created', user_id: 'old-user', created_at: '2026-08-14T08:00:00Z' },
    {
      action: 'updated',
      user_id: '<new-user>',
      created_at: '2026-08-14T09:00:00Z',
      changes: [{ field: 'notes', from: 'safe', to: '<script>alert(1)</script>' }],
    },
  ];
  const { app, context, elements } = loadSupervisorPage({ mergedEvents });

  context.renderSupervisorReviewTimeline(app, { work_order_history: [] }, { issue_history: [] });

  const html = elements.svReviewTimeline.innerHTML;
  assert.ok(html.indexOf('&lt;new-user&gt;') < html.indexOf('old-user'));
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<script>/);
});

test('supervisor review timeline translates stored action, field, and status codes', () => {
  const mergedEvents = [{
    action: 'work_order_synced', audit_source: 'issue', user_id: 'maintenance01',
    created_at: '2026-10-04T16:26:09Z', from_status: 'in_progress', to_status: 'completed',
    changes: [
      { field: 'completed_at', from: '', to: '2026-10-04T16:26:09Z' },
      { field: 'kb_review_status', from: 'not_ready', to: 'pending_review' },
      { field: 'llm_expected_fix', from: '舊建議', to: '' },
    ],
  }];
  const { app, context, elements } = loadSupervisorPage({ mergedEvents });

  context.renderSupervisorReviewTimeline(app, {}, {});

  const html = elements.svReviewTimeline.innerHTML;
  assert.match(html, /問題 · 同步工單狀態/);
  assert.match(html, /處理中 → 待驗證/);
  assert.match(html, /完成時間<\/b>：- → 2026\/10\/04 16:26:09/);
  assert.match(html, /知識審核狀態<\/b>：尚未就緒 → 待審核/);
  assert.match(html, /LLM 建議修正<\/b>：舊建議 → -/);
  assert.doesNotMatch(html, /work_order_synced|completed_at|pending_review|llm_expected_fix/);
});

test('supervisor review modal opens with escaped data and restores focus when closed', () => {
  const orders = [{
    id: 'WO-1',
    issue_id: 'ISS-1',
    status: 'completed',
    manual: '808d',
    alarm_code: '3000',
    machine_id: '<CNC-1>',
    priority: 'high',
    created_at: '2026-08-14T07:00:00Z',
    completed_at: '2026-08-14T09:00:00Z',
    description: '<unsafe symptom>',
    work_order_history: [{ to_status: 'in_progress', created_at: '2026-08-14T08:00:00Z' }],
  }];
  const issues = [{ issue_id: 'ISS-1', line_id: 'LINE-A', issue_history: [] }];
  const page = loadSupervisorPage({ orders, issues });

  page.window.openSupervisorReviewModal('WO-1');

  assert.equal(page.modal.classList.contains('show'), true);
  assert.equal(page.scroll.scrollTop, 0);
  assert.equal(page.closeButton.focused, true);
  assert.equal(page.state.get('supervisorCurrentReviewOrderId'), 'WO-1');
  assert.match(page.elements.svReviewSummary.innerHTML, /&lt;CNC-1&gt;/);
  assert.match(page.elements.svReviewRecords.innerHTML, /&lt;unsafe symptom&gt;/);
  assert.doesNotMatch(page.elements.svReviewRecords.innerHTML, /<unsafe symptom>/);

  page.window.closeSupervisorReviewModal();

  assert.equal(page.modal.classList.contains('show'), false);
  assert.equal(page.state.get('supervisorCurrentReviewOrderId'), null);
  assert.equal(page.trigger.focused, true);
});

test('assigned order has a readable history without stale completion or review actions', () => {
  const order = {
    id: '28579833', issue_id: 'ISS-1', status: 'assigned', priority: 'medium',
    created_at: '2026-10-06T12:43:35Z', updated_at: '2026-10-09T12:00:00Z',
    completed_at: '2026-10-06T12:47:21Z', completed_by: 'old-maintainer',
    work_order_history: [{ to_status: 'in_progress', created_at: '2026-10-06T12:45:07Z' }],
  };
  const { app, context, elements, window } = loadSupervisorPage({ orders: [order], issues: [
    { issue_id: 'ISS-1', line_id: 'LINE-A' },
  ] });
  assert.match(context.renderSupervisorResponsibilityOrder(app, order, { line_id: 'LINE-A' }),
    /查看完整紀錄/);
  window.openSupervisorReviewModal(order.id);
  assert.match(elements.svReviewSummary.innerHTML, /已指派/);
  assert.match(elements.svReviewSummary.innerHTML, /<span>完成<\/span><b>-<\/b>/);
  assert.doesNotMatch(elements.svReviewSummary.innerHTML, /2026\/10\/06 20:47/);
  assert.doesNotMatch(elements.svReviewRecords.innerHTML, /old-maintainer/);
  assert.doesNotMatch(elements.svReviewActions.innerHTML, /驗證通過|退回重工/);
  assert.equal(elements.svReviewActions.classList.contains('u-hidden'), true);
});

test('supervisor timeline groups duplicate stored copies without changing the source history', () => {
  const event = {
    action: 'created', audit_source: 'work order', user_id: 'maintenance01',
    created_at: '2026-08-14T08:00:00.123456Z', to_status: 'pending',
  };
  const mergedEvents = [
    { ...event, _request_id: 'import-1' },
    { ...event, from_status: '', fields: [], changes: [], _request_id: 'import-2' },
    { ...event, _request_id: 'import-3' },
  ];
  const before = JSON.stringify(mergedEvents);
  const { app, context, elements } = loadSupervisorPage({ mergedEvents });
  context.renderSupervisorReviewTimeline(app, {}, {});
  const html = elements.svReviewTimeline.innerHTML;
  assert.equal((html.match(/class="audit-event"/g) || []).length, 1);
  assert.match(html, /1 項事件 · 已合併 2 筆相同紀錄/);
  assert.match(html, /相同紀錄 × 3/);
  assert.equal(JSON.stringify(mergedEvents), before);
});

test('supervisor review shows the status transition only in the event heading', () => {
  const { app, context } = loadSupervisorPage();
  const changes = [{ field: 'status', from: 'in_progress', to: 'completed' },
    { field: 'completed_by', from: '', to: 'maintenance01' }];
  const html = context.renderSupervisorReviewChanges(app, {
    from_status: 'in_progress', to_status: 'completed', changes,
  });
  assert.equal((html.match(/<b>/g) || []).length, 1);
  assert.match(html, /maintenance01/);
  const withoutHeading = context.renderSupervisorReviewChanges(app, { changes });
  assert.equal((withoutHeading.match(/<b>/g) || []).length, 2);
});

test('supervisor timeline preserves distinct sources, times, actors, statuses, and changes', () => {
  const event = {
    action: 'updated', audit_source: 'work order', user_id: 'maintenance01',
    created_at: '2026-08-14T08:00:00.123456Z', from_status: 'pending', to_status: 'in_progress',
    fields: ['notes'], changes: [{ field: 'notes', from: '', to: 'checked' }],
  };
  const events = [
    event,
    { ...event, audit_source: 'issue' },
    { ...event, created_at: '2026-08-14T08:00:00.123457Z' },
    { ...event, user_id: 'maintenance02' },
    { ...event, to_status: 'completed' },
    { ...event, changes: [{ field: 'notes', from: '', to: 'repaired' }] },
    { ...event, action: 'reviewed' },
    { ...event, fields: ['resolution'] },
    { ...event, note: 'additional context' },
  ];
  const { context } = loadSupervisorPage();
  assert.equal(context.groupSupervisorReviewEvents(events).length, events.length);
  assert.equal(context.groupSupervisorReviewEvents([{ action: 'created' }, { action: 'created' }]).length, 2);
});

test('rework opens an inline form and cancel/blank input never send a request', async () => {
  const { app, context, elements, state } = loadSupervisorPage({ issues: [{ issue_id: 'ISS-1', version: 4 }] });
  app.apiJson = async () => assert.fail('No request expected');
  context.requestSupervisorRework('ISS-1');
  assert.equal(elements.svReworkForm.classList.contains('u-hidden'), false);
  assert.equal(state.get('supervisorReworkVersion'), 4);
  elements.svReworkNote.value = '  ';
  await context.submitSupervisorRework();
  assert.ok(elements.svReworkError.textContent);
  context.cancelSupervisorRework();
  assert.equal(elements.svReworkForm.classList.contains('u-hidden'), true);
  assert.equal(state.get('supervisorReworkIssueId'), null);
});

test('rework sends the captured version once and preserves input on failure', async () => {
  const { app, context, elements, state } = loadSupervisorPage({ issues: [{ issue_id: 'ISS-1', version: 4 }] });
  let reject;
  const calls = [];
  app.formatError = () => 'Version conflict';
  app.apiJson = (url, options) => {
    calls.push({ url, body: JSON.parse(options.body) });
    return new Promise((_, fail) => { reject = fail; });
  };
  context.requestSupervisorRework('ISS-1');
  elements.svReworkNote.value = '  Correct the root cause  ';
  state.set('supervisorIssues', [{ issue_id: 'ISS-1', version: 5 }]);
  const request = context.submitSupervisorRework();
  await context.submitSupervisorRework();
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], { url: '/issues/ISS-1', body: {
    status: 'open', operator_note: '[Supervisor rework] Correct the root cause', version: 4,
  } });
  assert.equal(elements.svReworkSubmit.disabled, true);
  context.cancelSupervisorRework();
  assert.equal(state.get('supervisorReworkIssueId'), 'ISS-1');
  reject(new Error('conflict'));
  await request;
  assert.equal(elements.svReworkError.textContent, 'Version conflict');
  assert.equal(elements.svReworkNote.value, '  Correct the root cause  ');
  assert.equal(elements.svReworkSubmit.disabled, false);
});

test('successful rework closes the dialog and refreshes the queue', async () => {
  const { app, context, elements, state, modal } = loadSupervisorPage({ issues: [{ issue_id: 'ISS-1', version: 4 }] });
  let refreshed = 0;
  context.loadSupervisorConsole = async () => { refreshed += 1; };
  context.setSupervisorResult = () => {};
  app.apiJson = async () => ({ status: 'ok' });
  modal.classList.add('show');
  context.requestSupervisorRework('ISS-1');
  elements.svReworkNote.value = 'Correct the cause';
  await context.submitSupervisorRework();
  assert.equal(refreshed, 1);
  assert.equal(modal.classList.contains('show'), false);
  assert.equal(state.get('supervisorReworkIssueId'), null);
  assert.equal(elements.svReworkNote.value, '');
});
