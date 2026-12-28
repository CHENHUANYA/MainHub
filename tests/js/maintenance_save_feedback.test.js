const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

function setup(apiJson) {
  const state = new Map([
    ['maintenanceCurrentOrderId', 'WO-1'],
    ['maintenanceOrders', [{ id: 'WO-1', status: 'in_progress', version: 3 }]],
  ]);
  const nodes = new Map();
  const get = (id) => {
    if (!nodes.has(id)) {
      const classes = new Set(['u-hidden']);
      nodes.set(id, {
        value: id === 'mtEditStatus' ? 'in_progress' : 'MOCK repair',
        textContent: '', disabled: false, focused: false,
        classList: { add: c => classes.add(c), remove: c => classes.delete(c), contains: c => classes.has(c) },
        focus() { this.focused = true; }, scrollIntoView() {},
      });
    }
    return nodes.get(id);
  };
  const app = { $: get, getState: key => state.get(key), setState: (key, value) => state.set(key, value),
    currentUserId: () => 'tech', formatError: e => e.message, apiJson };
  const context = { window: { AlarmApp: app, addEventListener() {}, alert() {} },
    document: { addEventListener() {}, querySelectorAll: () => [] } };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../../static/js/pages/maintenance.js'), 'utf8'), context);
  vm.runInContext('loadMaintenanceData = async () => true', context);
  return { context, get, state };
}

test('successful save leaves a visible confirmation after closing the modal', async () => {
  const { context, get, state } = setup(async () => ({ status: 'ok' }));
  await vm.runInContext('saveMaintenanceWorkOrder()', context);
  assert.match(get('mtWorkResult').textContent, /WO-1.*\u5df2\u5132\u5b58/);
  assert.equal(get('mtWorkResult').classList.contains('u-hidden'), false);
  assert.equal(get('mtWorkResult').focused, true);
  assert.equal(state.get('maintenanceCurrentOrderId'), null);
  assert.equal(get('mtSaveOrder').disabled, false);
});

test('failed save keeps the form open and shows the error beside the fields', async () => {
  const { context, get, state } = setup(async () => { throw new Error('save failed'); });
  await vm.runInContext('saveMaintenanceWorkOrder()', context);
  assert.equal(get('mtSaveResult').textContent, 'save failed');
  assert.equal(state.get('maintenanceCurrentOrderId'), 'WO-1');
  assert.equal(get('mtSaveOrder').disabled, false);
});

test('Escape leaves an open work order unchanged while the close button can dismiss it', () => {
  const { context, get, state } = setup(async () => ({ status: 'ok' }));
  get('maintenanceModal').classList.add('show');
  const event = {
    key: 'Escape', prevented: false, stopped: false,
    preventDefault() { this.prevented = true; },
    stopImmediatePropagation() { this.stopped = true; },
  };
  vm.runInContext('keepMaintenanceModalOpenOnEscape', context)(event);
  assert.equal(event.prevented, true);
  assert.equal(event.stopped, true);
  assert.equal(get('maintenanceModal').classList.contains('show'), true);
  assert.equal(state.get('maintenanceCurrentOrderId'), 'WO-1');

  vm.runInContext('closeMaintenanceModal()', context);
  assert.equal(get('maintenanceModal').classList.contains('show'), false);
  assert.equal(state.get('maintenanceCurrentOrderId'), null);
});

test('saving repair details does not present them as an LLM suggested fix', async () => {
  let sent;
  const { context, get, state } = setup(async (_url, options) => {
    sent = JSON.parse(options.body);
    return { status: 'ok' };
  });
  state.set('maintenanceOrders', [{ id: 'WO-1', status: 'in_progress', version: 3, rag_answer_id: '' }]);
  get('mtEditResolution').value = 'Repair result';
  await vm.runInContext('saveMaintenanceWorkOrder()', context);
  assert.equal(sent.resolution, 'Repair result');
  assert.equal(sent.llm_expected_fix, '');
});

test('saving an LLM linked order preserves its separate suggested fix', async () => {
  let sent;
  const { context, state } = setup(async (_url, options) => {
    sent = JSON.parse(options.body);
    return { status: 'ok' };
  });
  state.set('maintenanceOrders', [{ id: 'WO-1', status: 'in_progress', version: 3, rag_answer_id: 'answer-1' }]);
  await vm.runInContext('saveMaintenanceWorkOrder()', context);
  assert.equal(Object.hasOwn(sent, 'llm_expected_fix'), false);
});

test('returned knowledge sends only editable fields and confirms resubmission', async () => {
  let sent;
  const { context, get, state } = setup(async (_url, options) => {
    sent = JSON.parse(options.body);
    return { status: 'ok' };
  });
  state.set('maintenanceOrders', [{ id: 'WO-1', status: 'verified', kb_review_status: 'needs_revision', version: 7 }]);
  await vm.runInContext('saveMaintenanceWorkOrder()', context);
  assert.equal(sent.version, 7);
  assert.deepEqual(Object.keys(sent).sort(), ['notes', 'repair_action', 'resolution', 'root_cause', 'version']);
  assert.match(get('mtWorkResult').textContent, /WO-1/);
  assert.equal(state.get('maintenanceCurrentOrderId'), null);
});

test('returned knowledge requires complete repair content before sending', async () => {
  let calls = 0;
  const { context, get, state } = setup(async () => { calls += 1; return { status: 'ok' }; });
  state.set('maintenanceOrders', [{ id: 'WO-1', status: 'completed', kb_review_status: 'needs_revision', version: 7 }]);
  get('mtEditRootCause').value = '';
  await vm.runInContext('saveMaintenanceWorkOrder()', context);
  assert.equal(calls, 0);
  assert.notEqual(get('mtSaveResult').textContent, '');
  assert.equal(state.get('maintenanceCurrentOrderId'), 'WO-1');
});
