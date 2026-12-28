const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

function setup(orders, archivedOrders = []) {
  const board = { innerHTML: '', dataset: {} };
  const state = new Map([
    ['maintenanceOrders', orders],
    ['maintenanceArchivedOrders', archivedOrders],
  ]);
  const fields = {
    mtWorkView: { value: 'active' },
    mtPriorityFilter: { value: '' },
    mtWorkFilter: { value: '' },
  };
  let calendarItems = [];
  const app = {
    $: id => id === 'maintenanceWorkBoard' ? board : {},
    getState: key => state.get(key),
    esc: value => String(value),
    toJsArg: value => JSON.stringify(value),
    currentUserId: () => 'tech',
    calendarMonthKey: () => '2026-10',
    calendarDateKey: () => '2026-10-04',
    renderResolvedCalendar: ({ items }) => { calendarItems = items; },
  };
  const context = {
    window: { AlarmApp: app, addEventListener() {} },
    document: { getElementById: id => fields[id], addEventListener() {} },
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../../static/js/pages/maintenance.js'), 'utf8'), context);
  return { context, board, fields, getCalendarItems: () => calendarItems };
}

test('completed board shows the three most recently completed orders', () => {
  const orders = [
    { id: 'WO-4', status: 'completed', completed_at: '2026-10-04T14:00:00' },
    { id: 'WO-1', status: 'completed', completed_at: '2026-10-04T11:00:00' },
    { id: 'WO-3', status: 'completed', completed_at: '2026-10-04T13:00:00' },
    { id: 'WO-2', status: 'completed', completed_at: '2026-10-04T12:00:00' },
  ];
  const { context, board } = setup(orders);
  vm.runInContext('renderWorkOrders(filterWorkOrders(window.AlarmApp.getState("maintenanceOrders")))', context);
  assert.match(board.innerHTML, /#WO-4/);
  assert.match(board.innerHTML, /#WO-3/);
  assert.match(board.innerHTML, /#WO-2/);
  assert.doesNotMatch(board.innerHTML, /#WO-1/);
  assert.match(board.innerHTML, /完成/);
  assert.match(board.innerHTML, /僅顯示最近 3 張/);
});

test('resolved calendar retains older completed orders', () => {
  const orders = Array.from({ length: 4 }, (_, index) => ({
    id: `WO-${index + 1}`,
    status: 'completed',
    completed_at: `2026-10-04T1${index}:00:00`,
  }));
  const { context, getCalendarItems } = setup(orders);
  vm.runInContext('renderMaintenanceResolvedCalendar()', context);
  assert.equal(getCalendarItems().length, 4);
  assert.equal(getCalendarItems()[0].id, 'WO-1');
});

test('verified view shows a live verified order and keeps it in the resolved calendar', () => {
  const orders = [{
    id: 'WO-VERIFIED',
    status: 'verified',
    assigned_to: 'tech',
    completed_at: '2026-10-06T07:25:49Z',
  }];
  const { context, board, fields, getCalendarItems } = setup(orders);
  fields.mtWorkView.value = 'verified';

  vm.runInContext('renderWorkOrders(filterWorkOrders(window.AlarmApp.getState("maintenanceOrders")))', context);
  vm.runInContext('renderMaintenanceResolvedCalendar()', context);

  assert.match(board.innerHTML, /#WO-VERIFIED/);
  assert.match(board.innerHTML, /已驗證/);
  assert.match(board.innerHTML, /openMaintenanceModal/);
  assert.equal(getCalendarItems().length, 1);
  assert.equal(getCalendarItems()[0].id, 'WO-VERIFIED');
});
