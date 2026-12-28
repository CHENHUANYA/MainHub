const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

test('chat only offers knowledge-base saving to admins for sourced answers', () => {
  const context = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../../static/js/modules/chat.js'), 'utf8'), context);
  const canSave = vm.runInNewContext('canSaveAssistantMessage', context);
  const sourced = { citation_count: 1, citations: [{ page: 12 }] };
  assert.equal(canSave('官方手冊記載處理步驟。', sourced, 'admin'), true);
  assert.equal(canSave('官方手冊記載處理步驟。', sourced, 'maintenance'), false);
  assert.equal(canSave('目前沒有可查詢的資料。', { citation_count: 0, answer_state: 'unavailable' }, 'admin'), false);
  assert.equal(canSave('官方手冊記載處理步驟。', { ...sourced, answer_state: 'unavailable' }, 'admin'), false);
});

test('switching manuals clears the previous conversation and answer id', () => {
  const messages = { innerHTML: 'old 840D answer' };
  const suggestions = { classList: { remove(name) { assert.equal(name, 'u-hidden'); } } };
  const state = { chatCollection: '840d', chatHistory: [{ role: 'user', content: '840D question' }], lastAnswerId: 'old-id' };
  const buttons = [
    { dataset: { col: '840d' }, classList: { remove() {}, add() {} } },
    { dataset: { col: '808d' }, classList: { remove() {}, add() {} } },
  ];
  const app = {
    EMPTY_CHAT_HTML: '<p>開始新對話</p>',
    $(id) { return { chatMessages: messages, chatSuggestions: suggestions }[id]; },
    getState(key) { return state[key]; },
    setState(key, value) { state[key] = value; },
  };
  const context = {
    window: { AlarmApp: app },
    document: { querySelectorAll() { return buttons; } },
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../../static/js/modules/chat.js'), 'utf8'), context);
  context.window.AlarmApp.selectChatManual(buttons[1]);
  assert.equal(state.chatCollection, '808d');
  assert.equal(state.chatHistory.length, 0);
  assert.equal(state.lastAnswerId, '');
  assert.equal(messages.innerHTML, '<p>開始新對話</p>');
});

for (const action of ['switch', 'clear']) {
  test(`a pending reply cannot restore the previous conversation after ${action}`, async () => {
    let resolveRequest;
    let requests = 0;
    const rendered = [];
    const state = { chatCollection: 'manual_one', chatHistory: [] };
    const input = { value: 'question', classList: [], focus() {} };
    input.classList.add = () => {};
    const send = { disabled: false };
    const app = {
      EMPTY_CHAT_HTML: '',
      $: id => ({ chatInput: input, chatSendBtn: send, chatMessages: { innerHTML: '' } }[id]),
      getState: key => state[key], setState: (key, value) => { state[key] = value; },
      apiJson: () => { requests += 1; return new Promise(resolve => { resolveRequest = resolve; }); },
    };
    const context = { window: { AlarmApp: app }, document: { querySelectorAll: () => [] } };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../../static/js/modules/chat.js'), 'utf8'), context);
    context.appendMessage = (...args) => rendered.push(args);
    context.showTyping = context.removeTyping = () => {};
    const pending = context.sendChat();
    input.value = 'duplicate';
    await context.sendChat();
    assert.equal(requests, 1);
    if (action === 'switch') {
      context.selectChatManual({ dataset: { col: 'manual_two' }, classList: { add() {} } });
    } else context.clearChat();
    resolveRequest({ choices: [{ message: { content: 'old manual answer' } }], id: 'old-answer' });
    await pending;
    assert.equal(state.chatHistory.length, 0);
    assert.equal(state.lastAnswerId, '');
    assert.equal(rendered.filter(([role]) => role === 'assistant').length, 0);
    assert.equal(send.disabled, false);
  });
}
