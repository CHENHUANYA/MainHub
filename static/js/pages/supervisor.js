function supervisorApp() {
  return window.AlarmApp || null;
}

const VERIFIED_ORDER_STATUSES = new Set(['verified']);
const SUPERVISOR_RISK_STATUSES = new Set(['pending', 'assigned', 'in_progress']);
const SUPERVISOR_PRIORITIES = ['critical', 'high', 'medium', 'low'];
const SUPERVISOR_EDITABLE_STATUSES = ['pending', 'assigned', 'in_progress', 'cancelled'];
const SUPERVISOR_PRIORITY_SCORE = { critical: 0, high: 1, medium: 2, low: 3 };
const SUPERVISOR_PRIORITY_LABELS = { critical: '緊急', high: '高', medium: '中', low: '低' };
const SUPERVISOR_SECTIONS = new Set(['overview', 'verification', 'responsibility', 'lines', 'audit']);

function supervisorLabel(value, labels) {
  return labels ? (labels[value] || value || '-') : window.AlarmAudit.statusLabel(value);
}

function supervisorActorLabel(value) {
  return value === 'system' ? '系統' : (value || '-');
}

function activeSupervisorSectionFromHash() {
  const section = String(window.location.hash || '').replace(/^#/, '');
  return SUPERVISOR_SECTIONS.has(section) ? section : 'overview';
}

function selectSupervisorSection(section, updateHash = true) {
  const nextSection = SUPERVISOR_SECTIONS.has(section) ? section : 'overview';
  const currentSection = document.querySelector('[data-supervisor-section].active')?.dataset.supervisorSection;
  if (currentSection && currentSection !== nextSection) {
    clearSupervisorResult();
  }
  document.querySelectorAll('[data-supervisor-section]').forEach((panel) => {
    panel.classList.toggle('active', panel.dataset.supervisorSection === nextSection);
  });
  document.querySelectorAll('[data-supervisor-section-target]').forEach((button) => {
    const active = button.dataset.supervisorSectionTarget === nextSection;
    button.classList.toggle('active', active);
    if (active) {
      button.setAttribute('aria-current', 'page');
    } else {
      button.removeAttribute('aria-current');
    }
  });
  if (updateHash && window.location.hash !== `#${nextSection}`) {
    window.history.replaceState(null, '', `#${nextSection}`);
  }
}

function supervisorCsvCell(value) {
  const raw = String(value ?? '');
  const safe = /^\s*[=+\-@]/.test(raw) ? `'${raw}` : raw;
  const text = safe.replace(/"/g, '""');
  return `"${text}"`;
}

function downloadSupervisorCsv(filename, rows) {
  if (!rows.length) {
    setSupervisorResult('沒有可匯出的資料', true);
    return;
  }
  const csv = rows.map((row) => row.map(supervisorCsvCell).join(',')).join('\n');
  const blob = new Blob([`\ufeff${csv}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function supervisorJsArg(value) {
  return supervisorAttr(JSON.stringify(String(value ?? '')));
}

function supervisorAttr(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function supervisorEmpty(message) {
  return `<div class="wo-empty">${message}</div>`;
}

function supervisorTime(value) {
  if (!value) {
    return '-';
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return String(value);
  }
  return date.toLocaleString('zh-TW', { hour12: false });
}

function supervisorAgeHours(value, nowMs = Date.now()) {
  const date = new Date(value || '');
  if (Number.isNaN(date.getTime())) {
    return 0;
  }
  return Math.max(0, Math.round((nowMs - date.getTime()) / 360_000) / 10);
}

function isSupervisorOrderOverdue(order, nowMs = Date.now()) {
  const createdAtMs = Date.parse(order.created_at || '');
  return SUPERVISOR_RISK_STATUSES.has(order.status)
    && !Number.isNaN(createdAtMs)
    && nowMs - createdAtMs > 24 * 3_600_000;
}

function isSupervisorRiskOrder(order) {
  const priority = String(order.priority || '').toLowerCase();
  return (
    isSupervisorOrderOverdue(order) ||
    (SUPERVISOR_RISK_STATUSES.has(order.status) && !(order.assigned_to || '').trim()) ||
    (SUPERVISOR_RISK_STATUSES.has(order.status) && ['critical', 'high'].includes(priority))
  );
}

function setSupervisorResult(message, isError = false, resultId = 'svResult') {
  const app = supervisorApp();
  const result = app?.$(resultId);
  if (!app || !result) {
    return;
  }
  for (const id of ['svResult', 'svResponsibilityResult']) {
    if (id !== resultId) {
      const other = app.$(id);
      if (other) {
        app.setResultMessage(other, 'upload-result', '');
      }
    }
  }
  app.setResultMessage(result, `upload-result show${isError ? ' error' : ''}`, message);
}

function clearSupervisorResult() {
  const app = supervisorApp();
  if (!app) {
    return;
  }
  for (const id of ['svResult', 'svResponsibilityResult']) {
    const result = app.$(id);
    if (result) {
      app.setResultMessage(result, 'upload-result', '');
    }
  }
}

function activeSupervisorData() {
  const app = supervisorApp();
  return {
    issues: app?.getState('supervisorIssues') || [],
    orders: app?.getState('supervisorOrders') || [],
  };
}

function buildSupervisorIssueMap(issues) {
  return issues.reduce((map, issue) => {
    map.set(issue.issue_id, issue);
    return map;
  }, new Map());
}

function supervisorMaintenanceUsers() {
  const app = supervisorApp();
  const users = app?.getState('supervisorUsers') || [];
  return users.filter((user) => user.active !== false && user.role === 'maintenance');
}

function supervisorOption(app, value, label, selectedValue) {
  const selected = value === selectedValue ? 'selected' : '';
  return `<option value="${supervisorAttr(value)}" ${selected}>${app.esc(label)}</option>`;
}

function supervisorAssigneeOptions(selectedUserId) {
  const app = supervisorApp();
  const maintenanceUsers = supervisorMaintenanceUsers();
  return [
    `<option value="" ${selectedUserId ? '' : 'selected'}>未指派</option>`,
    ...maintenanceUsers.map((user) =>
      `<option value="${supervisorAttr(user.user_id)}" ${user.user_id === selectedUserId ? 'selected' : ''}>${app.esc(user.name || user.user_id)}</option>`,
    ),
  ].join('');
}

function supervisorPriorityOptions(selectedPriority) {
  const app = supervisorApp();
  if (!app) {
    return '';
  }
  return SUPERVISOR_PRIORITIES
    .map((priority) => supervisorOption(app, priority, supervisorLabel(priority, SUPERVISOR_PRIORITY_LABELS), selectedPriority))
    .join('');
}

function supervisorStatusOptions(selectedStatus) {
  const app = supervisorApp();
  if (!app) {
    return '';
  }
  return SUPERVISOR_EDITABLE_STATUSES
    .map((status) => supervisorOption(app, status, supervisorLabel(status), selectedStatus))
    .join('');
}

function renderSupervisorKpis(issueStats, orderStats, feedbackStats) {
  const app = supervisorApp();
  if (!app) {
    return;
  }
  app.$('svOpenIssues').textContent = String(issueStats?.unresolved ?? 0);
  app.$('svPendingVerification').textContent = String(orderStats?.pending_verification ?? 0);
  app.$('svOverdue').textContent = String(orderStats?.overdue_open ?? 0);
  app.$('svCompletionRate').textContent = `${orderStats?.completion_rate ?? 0}%`;
  app.$('svFeedbackRate').textContent = feedbackStats?.rate || '0%';
}

function renderSupervisorLineOptions(issues) {
  const app = supervisorApp();
  const filter = app?.$('svLineFilter');
  if (!app || !filter) {
    return;
  }
  const current = filter.value;
  const lines = [...new Set(issues.map((issue) => issue.line_id || '未指定'))].sort();
  filter.innerHTML = [
    '<option value="">全部產線</option>',
    ...lines.map((line) => `<option value="${supervisorAttr(line)}">${app.esc(line)}</option>`),
  ].join('');
  filter.value = lines.includes(current) ? current : '';
}

function renderSupervisorBulkAssigneeOptions() {
  const app = supervisorApp();
  const target = app?.$('svBulkAssignee');
  if (!app || !target) {
    return;
  }
  const maintenanceUsers = supervisorMaintenanceUsers();
  target.innerHTML = [
    '<option value="">保留負責人</option>',
    '<option value="__unassigned__">未指派</option>',
    ...maintenanceUsers.map((user) =>
      `<option value="${supervisorAttr(user.user_id)}">${app.esc(user.name || user.user_id)}</option>`,
    ),
  ].join('');
}

function supervisorReviewDuration(startValue, endValue) {
  const start = new Date(startValue || '');
  const end = new Date(endValue || '');
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) {
    return '-';
  }
  const minutes = Math.round((end - start) / 60_000);
  if (minutes < 60) return `${minutes} 分鐘`;
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return remainder ? `${hours} 小時 ${remainder} 分鐘` : `${hours} 小時`;
}

function supervisorReviewStartTime(order) {
  const events = Array.isArray(order.work_order_history) ? order.work_order_history : [];
  const started = events.filter((event) => event.to_status === 'in_progress')
    .sort((left, right) => new Date(right.created_at || 0) - new Date(left.created_at || 0))[0];
  return started?.created_at || order.created_at || '';
}

function supervisorReviewField(app, title, value, wide = false) {
  const content = String(value || '').trim() || '尚未填寫';
  return `<article class="sv-review-field${wide ? ' wide' : ''}">
    <h3>${app.esc(title)}</h3>
    <div>${app.esc(content)}</div>
  </article>`;
}

function renderSupervisorReviewChanges(app, event) {
  return window.AlarmAudit.renderChanges(app, event);
}

function groupSupervisorReviewEvents(events) {
  const canonical = (value) => {
    if (Array.isArray(value)) return value.map(canonical);
    if (value && typeof value === 'object') {
      return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]));
    }
    return value;
  };
  const groups = new Map();
  events.forEach((event, index) => {
    // Request IDs identify stored copies; keep every other detail in the comparison.
    const { _request_id, ...content } = event;
    const key = event.created_at ? JSON.stringify(canonical({
      ...content,
      from_status: event.from_status || '',
      to_status: event.to_status || '',
      fields: event.fields || [],
      changes: event.changes || [],
    })) : `undated:${index}`;
    const group = groups.get(key);
    if (group) group.count += 1;
    else groups.set(key, { event, count: 1 });
  });
  return [...groups.values()];
}

function renderSupervisorReviewTimeline(app, order, issue) {
  const box = app.$('svReviewTimeline');
  if (!box) return;
  const events = (window.AlarmAudit?.mergeEvents(order.work_order_history, issue?.issue_history) || [])
    .slice()
    .reverse();
  if (!events.length) {
    box.innerHTML = '<div class="sv-review-section-title">處理時間線</div><div class="wo-empty">目前沒有歷程紀錄</div>';
    return;
  }
  const groups = groupSupervisorReviewEvents(events);
  const mergedCount = events.length - groups.length;
  box.innerHTML = `<div class="sv-review-section-title">處理時間線 <span>${groups.length} 項事件${mergedCount ? ` · 已合併 ${mergedCount} 筆相同紀錄` : ''}</span></div>
    ${groups.map(({ event, count }) => {
      const source = window.AlarmAudit.sourceLabel(event.audit_source || 'work order');
      const action = window.AlarmAudit.actionLabel(event.action, event.audit_source);
      const statusText = event.from_status || event.to_status
        ? `${window.AlarmAudit.statusLabel(event.from_status)} → ${window.AlarmAudit.statusLabel(event.to_status)}`
        : '';
      return `<div class="audit-event">
        <div class="audit-dot"></div>
        <div class="audit-body">
          <div class="audit-title">${app.esc(source)} · ${app.esc(action)}${statusText ? `<span>${app.esc(statusText)}</span>` : ''}</div>
          <div class="audit-meta">${app.esc(event.user_id === 'system' ? '系統' : (event.user_id || '系統'))} · ${app.esc(supervisorTime(event.created_at))}</div>
          ${count > 1 ? `<div class="audit-meta">相同紀錄 × ${count}</div>` : ''}
          ${renderSupervisorReviewChanges(app, event)}
        </div>
      </div>`;
    }).join('')}`;
}

function openSupervisorReviewModal(orderId) {
  const app = supervisorApp();
  const order = (app?.getState('supervisorOrders') || []).find((item) => item.id === orderId);
  if (!app || !order) return;
  const issue = (app.getState('supervisorIssues') || []).find((item) => item.issue_id === order.issue_id) || null;
  const modal = app.$('svReviewModal');
  if (!modal) return;

  cancelSupervisorRework();
  app.setState('supervisorCurrentReviewOrderId', orderId);
  app.$('svReviewModalTitle').textContent = `完整維修紀錄 · 工單 #${order.id}`;
  app.$('svReviewModalSubtitle').textContent = `問題 ${order.issue_id || 'N/A'} · ${String(order.manual || window.AlarmApp.getState('defaultManual')).toUpperCase()}`;

  const startedAt = ['pending', 'assigned', 'cancelled'].includes(order.status)
    ? '' : supervisorReviewStartTime(order);
  const completedAt = ['completed', 'verified'].includes(order.status)
    ? (order.completed_at || '') : '';
  app.$('svReviewSummary').innerHTML = `
    <div class="sv-review-summary-main">
      <div class="sv-review-alarm">${order.alarm_code && order.alarm_code !== 'SYMPTOM' ? `Alarm ${app.esc(order.alarm_code)}` : '無警報碼'}</div>
      <div class="wo-meta">
        <span class="wo-badge">${app.esc(supervisorLabel(order.status))}</span>
        <span class="wo-badge">${app.esc(order.machine_id || '未指定機台')}</span>
        <span class="wo-badge">${app.esc(issue?.line_id || '未指定產線')}</span>
        <span class="wo-badge">${app.esc(supervisorLabel(order.priority || 'medium', SUPERVISOR_PRIORITY_LABELS))}</span>
      </div>
    </div>
    <div class="sv-review-time-grid">
      <div><span>建立</span><b>${app.esc(supervisorTime(order.created_at))}</b></div>
      <div><span>開始處理</span><b>${app.esc(supervisorTime(startedAt))}</b></div>
      <div><span>完成</span><b>${app.esc(supervisorTime(completedAt))}</b></div>
      <div><span>處理耗時</span><b>${app.esc(supervisorReviewDuration(startedAt, completedAt))}</b></div>
    </div>`;

  const symptom = order.description || issue?.original_description || issue?.description || '';
  const completedActor = ['completed', 'verified'].includes(order.status)
    ? (order.completed_by || order.updated_by) : '';
  app.$('svReviewRecords').innerHTML = [
    supervisorReviewField(app, '問題／症狀', symptom, true),
    supervisorReviewField(app, '根本原因', order.root_cause),
    supervisorReviewField(app, '實際維修動作', order.repair_action),
    supervisorReviewField(app, '處理結果／解決方案', order.resolution, true),
    supervisorReviewField(app, '維修備註', window.AlarmAudit?.displayNote(order.notes) || order.notes, true),
    supervisorReviewField(app, '人員紀錄', `負責：${supervisorActorLabel(order.assigned_to)}\n接受：${supervisorActorLabel(order.accepted_by)}\n完成：${supervisorActorLabel(completedActor)}`),
    supervisorReviewField(app, '故障分類', order.failure_category || '未分類'),
  ].join('');

  renderSupervisorReviewTimeline(app, order, issue);
  const answerId = order.rag_answer_id || issue?.rag_answer_id || '';
  const canReview = order.status === 'completed';
  app.$('svReviewActions').innerHTML = `
    ${answerId ? `<button class="wo-btn alt" type="button" data-on-click="AnswerTrace.open" data-action-args="[${supervisorJsArg(answerId)}]">查看原回答</button>` : ''}
    ${canReview && order.issue_id ? `<button class="wo-btn danger" type="button" data-on-click="requestSupervisorRework" data-action-args="[${supervisorJsArg(order.issue_id)}]">退回重工</button>` : ''}
    ${canReview ? `<button class="wo-btn" type="button" data-on-click="verifySupervisorOrder" data-action-args="[${supervisorJsArg(order.id)}]">驗證通過</button>` : ''}`;
  if (app.$('svReviewActions').innerHTML.trim()) app.$('svReviewActions').classList.remove('u-hidden');
  else app.$('svReviewActions').classList.add('u-hidden');

  app.setState('supervisorReviewReturnFocus', document.activeElement);
  modal.classList.add('show');
  modal.querySelector('.sv-review-scroll').scrollTop = 0;
  modal.querySelector('.close-x')?.focus();
}

function closeSupervisorReviewModal() {
  const app = supervisorApp();
  const modal = app?.$('svReviewModal');
  if (!app || !modal) return;
  if (app.getState('supervisorReworkSubmitting')) return;
  cancelSupervisorRework();
  modal.classList.remove('show');
  app.setState('supervisorCurrentReviewOrderId', null);
  const returnFocus = app.getState('supervisorReviewReturnFocus');
  if (returnFocus && document.contains(returnFocus)) returnFocus.focus();
  app.setState('supervisorReviewReturnFocus', null);
}

function renderSupervisorVerificationOrder(app, order, issue) {
  const answerId = order.rag_answer_id || issue?.rag_answer_id || '';
  const answerButton = answerId
    ? `<button class="wo-btn alt" type="button" data-on-click="AnswerTrace.open" data-action-args="[${supervisorJsArg(answerId)}]">查看原回答</button>`
    : '';
  return `<div class="role-row">
    <div>
      <div class="wo-code">#${app.esc(order.id)} | ${app.esc(order.alarm_code && order.alarm_code !== 'SYMPTOM' ? order.alarm_code : '無警報碼')}</div>
      <div class="wo-desc">${app.esc(order.resolution || order.description || '')}</div>
      <div class="wo-meta">
        <span class="wo-badge">問題 ${app.esc(order.issue_id || '-')}</span>
        <span class="wo-badge">產線 ${app.esc(issue?.line_id || '-')}</span>
        <span class="wo-badge">機台 ${app.esc(order.machine_id || '-')}</span>
        <span class="wo-badge">完成者 ${app.esc(supervisorActorLabel(order.completed_by || order.updated_by))}</span>
      </div>
    </div>
    <div class="role-row-actions">
      <button class="wo-btn" type="button" data-on-click="openSupervisorReviewModal" data-action-args="[${supervisorJsArg(order.id)}]">查看完整紀錄</button>
      ${answerButton}
    </div>
  </div>`;
}

function renderSupervisorVerificationQueue() {
  const app = supervisorApp();
  const queue = app?.$('svVerificationQueue');
  if (!app || !queue) {
    return;
  }
  const { issues, orders } = activeSupervisorData();
  const issueById = buildSupervisorIssueMap(issues);
  const completed = orders.filter((order) => order.status === 'completed');
  if (!completed.length) {
    queue.innerHTML = supervisorEmpty('目前沒有待驗證工單');
    return;
  }
  queue.innerHTML = completed
    .map((order) => renderSupervisorVerificationOrder(app, order, issueById.get(order.issue_id) || null))
    .join('');
}

function supervisorOrderMatchesText(order, issue, textFilter) {
  if (!textFilter) {
    return true;
  }
  return [order.id, order.issue_id, order.machine_id, order.assigned_to, order.updated_by, issue.description]
    .some((value) => String(value || '').toLowerCase().includes(textFilter));
}

function readSupervisorFilters(app) {
  return {
    line: app.$('svLineFilter')?.value || '',
    status: app.$('svStatusFilter')?.value || '',
    priority: app.$('svPriorityFilter')?.value || '',
    riskOnly: Boolean(app.$('svRiskOnly')?.checked),
    text: String(app.$('svTextFilter')?.value || '').trim().toLowerCase(),
  };
}

function supervisorOrderMatchesFilters(order, issue, filters) {
  const line = issue.line_id || '';
  if (filters.line && line !== filters.line) {
    return false;
  }
  if (filters.status && order.status !== filters.status) {
    return false;
  }
  if (filters.priority && order.priority !== filters.priority) {
    return false;
  }
  if (filters.riskOnly && !isSupervisorRiskOrder(order)) {
    return false;
  }
  return supervisorOrderMatchesText(order, issue, filters.text);
}

function visibleSupervisorOrders(app, issues, orders) {
  const filters = readSupervisorFilters(app);
  const issueById = buildSupervisorIssueMap(issues);
  const visibleOrders = orders.filter((order) => {
    if (VERIFIED_ORDER_STATUSES.has(order.status)) {
      return false;
    }
    return supervisorOrderMatchesFilters(order, issueById.get(order.issue_id) || {}, filters);
  });
  return { issueById, visibleOrders };
}

function renderSupervisorResponsibilityOrder(app, order, issue) {
  const answerId = order.rag_answer_id || issue.rag_answer_id || '';
  const answerButton = answerId
    ? `<button class="wo-btn alt" type="button" data-on-click="AnswerTrace.open" data-action-args="[${supervisorJsArg(answerId)}]">查看原回答</button>`
    : '';
  const editable = order.status !== 'completed';
  const editControls = editable ? `<div class="sv-order-edit">
    <select class="wo-select" id="svAssignee_${supervisorAttr(order.id)}" aria-label="負責人">${supervisorAssigneeOptions(order.assigned_to || '')}</select>
    <select class="wo-select" id="svPriority_${supervisorAttr(order.id)}" aria-label="優先等級">${supervisorPriorityOptions(order.priority || 'medium')}</select>
    <select class="wo-select" id="svStatus_${supervisorAttr(order.id)}" aria-label="狀態">${supervisorStatusOptions(order.status || 'pending')}</select>
    <button class="wo-btn alt" type="button" data-on-click="updateSupervisorOrder" data-action-args="[${supervisorJsArg(order.id)}]">更新</button>
  </div>` : '';
  return `<div class="role-row compact">
    <div>
      <div class="wo-code">#${app.esc(order.id)} | ${app.esc(supervisorLabel(order.status))}</div>
      <div class="wo-desc">${app.esc(order.description || issue.description || '')}</div>
      <div class="wo-meta">
        <span class="wo-badge">負責 ${app.esc(order.assigned_to || '未指派')}</span>
        <span class="wo-badge">更新 ${app.esc(supervisorActorLabel(order.updated_by))}</span>
        <span class="wo-badge">${app.esc(supervisorTime(order.updated_at))}</span>
        <span class="wo-badge">產線 ${app.esc(issue.line_id || '-')}</span>
      </div>
      ${editControls}
      <div class="role-row-actions">
        <button class="wo-btn alt" type="button" data-on-click="openSupervisorReviewModal" data-action-args="[${supervisorJsArg(order.id)}]">查看完整紀錄</button>
        ${answerButton}
      </div>
    </div>
  </div>`;
}

function renderSupervisorResponsibility() {
  const app = supervisorApp();
  const list = app?.$('svResponsibilityList');
  if (!app || !list) {
    return;
  }
  const { issues, orders } = activeSupervisorData();
  const { issueById, visibleOrders } = visibleSupervisorOrders(app, issues, orders);
  app.setState('supervisorVisibleOrders', visibleOrders);
  if (!visibleOrders.length) {
    list.innerHTML = supervisorEmpty('沒有符合條件的責任項目');
    return;
  }
  list.innerHTML = visibleOrders
    .map((order) => renderSupervisorResponsibilityOrder(app, order, issueById.get(order.issue_id) || {}))
    .join('');
}

function renderSupervisorRiskHotlist() {
  const app = supervisorApp();
  const target = app?.$('svRiskHotlist');
  if (!app || !target) {
    return;
  }
  const { issues, orders } = activeSupervisorData();
  const issueById = buildSupervisorIssueMap(issues);
  const riskOrders = orders
    .filter(isSupervisorRiskOrder)
    .sort((left, right) => {
      const leftScore = SUPERVISOR_PRIORITY_SCORE[left.priority] ?? 4;
      const rightScore = SUPERVISOR_PRIORITY_SCORE[right.priority] ?? 4;
      return leftScore - rightScore || supervisorAgeHours(right.created_at) - supervisorAgeHours(left.created_at);
    })
    .slice(0, 6);
  if (!riskOrders.length) {
    target.innerHTML = supervisorEmpty('目前沒有風險項目');
    return;
  }
  target.innerHTML = riskOrders.map((order) => {
    const issue = issueById.get(order.issue_id) || {};
    const reasons = [
      isSupervisorOrderOverdue(order) ? '逾期' : '',
      !(order.assigned_to || '').trim() ? '未指派' : '',
      ['critical', 'high'].includes(String(order.priority || '').toLowerCase())
        ? supervisorLabel(order.priority, SUPERVISOR_PRIORITY_LABELS) : '',
    ].filter(Boolean).join(' / ');
    return `<div class="sv-risk-card">
      <div class="risk-title">#${app.esc(order.id)} ${app.esc(order.alarm_code && order.alarm_code !== 'SYMPTOM' ? order.alarm_code : '無警報碼')}</div>
      <div class="risk-body">
        ${app.esc(reasons || '風險')}<br>
        ${app.esc(order.machine_id || '-')} | ${app.esc(issue.line_id || '-')} | ${app.esc(String(supervisorAgeHours(order.created_at)))}h<br>
        ${app.esc(order.description || issue.description || '')}
      </div>
    </div>`;
  }).join('');
}

function exportSupervisorCsv() {
  const app = supervisorApp();
  const orders = app?.getState('supervisorVisibleOrders') || [];
  const issueById = buildSupervisorIssueMap(app?.getState('supervisorIssues') || []);
  downloadSupervisorCsv('supervisor-work-orders.csv', [
    ['id', 'issue_id', 'status', 'priority', 'machine_id', 'line_id', 'assigned_to', 'age_hours', 'description'],
    ...orders.map((order) => {
      const issue = issueById.get(order.issue_id) || {};
      return [
        order.id,
        order.issue_id,
        order.status,
        order.priority,
        order.machine_id,
        issue.line_id,
        order.assigned_to,
        supervisorAgeHours(order.created_at),
        order.description || issue.description || '',
      ];
    }),
  ]);
}

function supervisorOrderVersion(app, orderId) {
  return (app?.getState('supervisorOrders') || []).find((item) => item.id === orderId)?.version;
}

function supervisorIssueVersion(app, issueId) {
  return (app?.getState('supervisorIssues') || []).find((item) => item.issue_id === issueId)?.version;
}

function supervisorWorkOrderPatch(app, orderId, values) {
  const version = supervisorOrderVersion(app, orderId);
  return {
    ...values,
    ...(values.version !== undefined || version === undefined ? {} : { version }),
  };
}

async function patchSupervisorOrder(app, orderId, values) {
  const data = await app.apiJson(`/work-orders/${encodeURIComponent(orderId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(supervisorWorkOrderPatch(app, orderId, values)),
  });
  if (data.status !== 'ok') {
    throw new Error(data.message || '更新失敗');
  }
  return data;
}

async function updateSupervisorOrder(orderId) {
  const app = supervisorApp();
  if (!app) {
    return;
  }
  const assignee = app.$(`svAssignee_${orderId}`)?.value || '';
  const priority = app.$(`svPriority_${orderId}`)?.value || 'medium';
  const status = app.$(`svStatus_${orderId}`)?.value || 'pending';
  try {
    await patchSupervisorOrder(app, orderId, { assigned_to: assignee, priority, status });
    setSupervisorResult(`工單 #${orderId} 已更新`, false, 'svResponsibilityResult');
    await loadSupervisorConsole();
  } catch (error) {
    setSupervisorResult(app.formatError(error, '工單更新失敗'), true, 'svResponsibilityResult');
  }
}

function closeSupervisorBulkConfirm() {
  const app = supervisorApp();
  const modal = app?.$('svBulkConfirmModal');
  if (!app || !modal || app.getState('supervisorBulkSubmitting')) return;
  modal.classList.remove('show');
  app.setState('supervisorBulkPending', null);
  const returnFocus = app.getState('supervisorBulkReturnFocus');
  if (returnFocus && document.contains(returnFocus)) returnFocus.focus();
  app.setState('supervisorBulkReturnFocus', null);
}

function bulkUpdateSupervisorOrders() {
  const app = supervisorApp();
  if (!app) {
    return;
  }
  const orders = (app.getState('supervisorVisibleOrders') || [])
    .filter((order) => order.status !== 'completed');
  if (!orders.length) {
    setSupervisorResult('目前清單沒有可編輯的工單', true, 'svResponsibilityResult');
    return;
  }
  const assigneeValue = app.$('svBulkAssignee')?.value || '';
  const priority = app.$('svBulkPriority')?.value || '';
  const status = app.$('svBulkStatus')?.value || '';
  if (!assigneeValue && !priority && !status) {
    setSupervisorResult('請至少選擇一個批次更新欄位', true, 'svResponsibilityResult');
    return;
  }
  const assignedTo = assigneeValue === '__unassigned__' ? '' : assigneeValue;
  const values = {
    ...(assigneeValue ? { assigned_to: assignedTo } : {}),
    ...(priority ? { priority } : {}),
    ...(status ? { status } : {}),
  };
  const changes = [
    assigneeValue ? `負責人：${assignedTo || '未指派'}` : '',
    priority ? `優先級：${supervisorLabel(priority, SUPERVISOR_PRIORITY_LABELS)}` : '',
    status ? `狀態：${supervisorLabel(status)}` : '',
  ].filter(Boolean).join('；');
  const modal = app.$('svBulkConfirmModal');
  if (!modal) return;
  app.setState('supervisorBulkPending', { orderIds: orders.map((order) => order.id), values });
  app.setState('supervisorBulkReturnFocus', document.activeElement);
  app.$('svBulkConfirmText').textContent = `將更新目前清單中的 ${orders.length} 張工單。${changes}。`;
  modal.classList.add('show');
  app.$('svBulkConfirmCancel')?.focus();
}

async function confirmSupervisorBulkUpdate() {
  const app = supervisorApp();
  const pending = app?.getState('supervisorBulkPending');
  if (!app || !pending || app.getState('supervisorBulkSubmitting')) return;
  app.setState('supervisorBulkSubmitting', true);
  const submit = app.$('svBulkConfirmSubmit');
  const cancel = app.$('svBulkConfirmCancel');
  submit.disabled = true;
  cancel.disabled = true;
  submit.textContent = '更新中…';
  let updated = 0;
  const failedIds = [];
  try {
    for (const orderId of pending.orderIds) {
      try {
        await patchSupervisorOrder(app, orderId, pending.values);
        updated += 1;
      } catch (_) {
        failedIds.push(orderId);
      }
    }
    const failedText = failedIds.length ? `；失敗：${failedIds.join(', ')}` : '';
    setSupervisorResult(`批次更新完成：${updated} 張已更新${failedText}`, failedIds.length > 0, 'svResponsibilityResult');
  } finally {
    app.setState('supervisorBulkSubmitting', false);
    submit.disabled = false;
    cancel.disabled = false;
    submit.textContent = '確認更新';
    closeSupervisorBulkConfirm();
  }
  await loadSupervisorConsole();
}

function renderSupervisorLineOverview(issueStats, orderStats) {
  const app = supervisorApp();
  const target = app?.$('svLineOverview');
  if (!app || !target) {
    return;
  }
  const lineEntries = Object.entries(issueStats?.by_line || {}).sort((left, right) => left[0].localeCompare(right[0]));
  const machineEntries = orderStats?.top_machines || [];
  target.innerHTML = `
    <div class="role-mini-grid">
      ${lineEntries.length ? lineEntries.map(([line, count]) => `<div class="role-mini-card"><span>${app.esc(line)}</span><b>${count}</b><small>問題</small></div>`).join('') : supervisorEmpty('目前沒有產線問題統計')}
    </div>
    <div class="role-subtitle">高頻機台</div>
    <div class="role-mini-grid">
      ${machineEntries.length ? machineEntries.map((item) => `<div class="role-mini-card"><span>${app.esc(item.machine_id)}</span><b>${app.esc(String(item.count))}</b><small>工單</small></div>`).join('') : supervisorEmpty('沒有機台統計')}
    </div>`;
}

function renderSupervisorAudit() {
  const app = supervisorApp();
  const target = app?.$('svAuditReview');
  if (!app || !target) {
    return;
  }
  const { issues, orders } = activeSupervisorData();
  const events = [
    ...issues.flatMap((issue) => (Array.isArray(issue.issue_history) ? issue.issue_history.map((event) => ({ ...event, source_id: issue.issue_id, audit_source: 'issue' })) : [])),
    ...orders.flatMap((order) => (Array.isArray(order.work_order_history) ? order.work_order_history.map((event) => ({ ...event, source_id: order.id, audit_source: 'work order' })) : [])),
  ].sort((left, right) => new Date(right.created_at || 0) - new Date(left.created_at || 0));
  const limit = app.getState('supervisorAuditLimit') || 12;
  const moreRow = app.$('svAuditMoreRow');
  if (moreRow) moreRow.hidden = events.length <= limit;
  if (!events.length) {
    target.innerHTML = supervisorEmpty('尚無稽核事件');
    return;
  }
  target.innerHTML = events.slice(0, limit).map((event) => {
    const statusText = event.from_status || event.to_status
      ? `${window.AlarmAudit.statusLabel(event.from_status)} → ${window.AlarmAudit.statusLabel(event.to_status)}` : '';
    const changes = window.AlarmAudit?.renderChanges(app, event) || '';
    const source = window.AlarmAudit.sourceLabel(event.audit_source);
    const action = window.AlarmAudit.actionLabel(event.action, event.audit_source);
    return `<div class="audit-event">
      <div class="audit-dot"></div>
      <div class="audit-body">
        <div class="audit-title">${app.esc(source)} ${app.esc(event.source_id)} ${statusText ? `<span>${app.esc(statusText)}</span>` : ''}</div>
        <div class="audit-meta">${app.esc(action)} 由 ${app.esc(event.user_id === 'system' ? '系統' : (event.user_id || '系統'))} | ${app.esc(supervisorTime(event.created_at))}</div>
        ${changes}
      </div>
    </div>`;
  }).join('');
}

function showMoreSupervisorAudit() {
  const app = supervisorApp();
  app.setState('supervisorAuditLimit', (app.getState('supervisorAuditLimit') || 12) + 12);
  renderSupervisorAudit();
}

async function loadSupervisorConsole() {
  const app = supervisorApp();
  if (!app) {
    return;
  }
  try {
    const [issuesData, ordersData, issueStats, orderStats, feedbackStats, usersData] = await Promise.all([
      app.apiPaged('/issues/page', 'issues'),
      app.apiPaged('/work-orders/page', 'orders'),
      app.apiJson('/issues/stats'),
      app.apiJson('/work-orders/stats'),
      app.apiJson('/feedback/stats'),
      app.apiJson('/users').catch(() => ({ users: [] })),
    ]);
    app.patchState({
      supervisorIssues: issuesData.issues || [],
      supervisorOrders: ordersData.orders || [],
      supervisorUsers: usersData.users || [],
    });
    renderSupervisorKpis(issueStats, orderStats, feedbackStats);
    renderSupervisorLineOptions(issuesData.issues || []);
    renderSupervisorBulkAssigneeOptions();
    renderSupervisorVerificationQueue();
    renderSupervisorRiskHotlist();
    renderSupervisorResponsibility();
    renderSupervisorLineOverview(issueStats, orderStats);
    renderSupervisorAudit();
  } catch (error) {
    setSupervisorResult(app.formatError(error, '主管工作台載入失敗'), true);
  }
}

async function verifySupervisorOrder(orderId) {
  const app = supervisorApp();
  if (app?.getState('supervisorReworkSubmitting')) return;
  const order = (app?.getState('supervisorOrders') || []).find((item) => item.id === orderId);
  if (!app || !order) {
    return;
  }
  try {
    await patchSupervisorOrder(app, orderId, { status: 'verified' });
    setSupervisorResult(`工單 #${orderId} 已驗證`);
    closeSupervisorReviewModal();
    await loadSupervisorConsole();
  } catch (error) {
    setSupervisorResult(app.formatError(error, '驗證失敗'), true);
  }
}

function setSupervisorReworkError(message, invalidInput = true) {
  const app = supervisorApp();
  const input = app?.$('svReworkNote');
  const errorBox = app?.$('svReworkError');
  if (errorBox) errorBox.textContent = message;
  if (message && invalidInput) input?.setAttribute?.('aria-invalid', 'true');
  else input?.removeAttribute?.('aria-invalid');
}

function cancelSupervisorRework() {
  const app = supervisorApp();
  if (!app || app.getState('supervisorReworkSubmitting')) return;
  app.$('svReworkForm')?.classList.add('u-hidden');
  app.$('svReviewActions')?.classList.remove('u-hidden');
  if (app.$('svReworkNote')) app.$('svReworkNote').value = '';
  setSupervisorReworkError('');
  app.setState('supervisorReworkIssueId', null);
  app.setState('supervisorReworkVersion', undefined);
}

function requestSupervisorRework(issueId) {
  const app = supervisorApp();
  const form = app?.$('svReworkForm');
  if (!app || !form || app.getState('supervisorReworkSubmitting')) return;
  cancelSupervisorRework();
  app.setState('supervisorReworkIssueId', issueId);
  app.setState('supervisorReworkVersion', supervisorIssueVersion(app, issueId));
  form.classList.remove('u-hidden');
  app.$('svReviewActions')?.classList.add('u-hidden');
  form.scrollIntoView?.({ block: 'nearest' });
  app.$('svReworkNote')?.focus();
}

async function submitSupervisorRework() {
  const app = supervisorApp();
  const issueId = app?.getState('supervisorReworkIssueId');
  if (!app || !issueId || app.getState('supervisorReworkSubmitting')) return;
  const input = app.$('svReworkNote');
  const note = (input?.value || '').trim();
  if (!note || note.length > 9000) {
    setSupervisorReworkError(!note ? '請填寫退回原因。' : '退回原因請勿超過 9000 字。');
    input?.focus();
    return;
  }
  setSupervisorReworkError('');
  app.setState('supervisorReworkSubmitting', true);
  app.$('svReworkSubmit').disabled = true;
  app.$('svReworkCancel').disabled = true;
  app.$('svReworkSubmit').textContent = '退回中…';
  try {
    const version = app.getState('supervisorReworkVersion');
    await app.apiJson(`/issues/${encodeURIComponent(issueId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        status: 'open',
        operator_note: `[Supervisor rework] ${note}`,
        ...(version === undefined ? {} : { version }),
      }),
    });
    app.setState('supervisorReworkSubmitting', false);
    setSupervisorResult(`問題 ${issueId} 已退回重工`);
    closeSupervisorReviewModal();
    await loadSupervisorConsole();
  } catch (error) {
    setSupervisorReworkError(app.formatError(error, '退回重工失敗；請重新載入工單確認狀態後再操作。'), false);
  } finally {
    app.setState('supervisorReworkSubmitting', false);
    app.$('svReworkSubmit').disabled = false;
    app.$('svReworkCancel').disabled = false;
    app.$('svReworkSubmit').textContent = '確認退回';
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  if (!await window.AlarmApp?.loadCompanyConfig()) return;
  const app = supervisorApp();
  if (!app) {
    return;
  }
  app.initCommonPageBindings();
  app.$('supervisorUserLabel').textContent = `${app.currentUserId()} (${app.currentUserRole()})`;
  document.querySelectorAll('[data-supervisor-section-target]').forEach((button) => {
    button.addEventListener('click', () => selectSupervisorSection(button.dataset.supervisorSectionTarget));
  });
  window.addEventListener('hashchange', () => selectSupervisorSection(activeSupervisorSectionFromHash(), false));
  selectSupervisorSection(activeSupervisorSectionFromHash(), false);
  ['svLineFilter', 'svStatusFilter', 'svPriorityFilter', 'svTextFilter', 'svRiskOnly'].forEach((id) => {
    app.$(id)?.addEventListener('input', renderSupervisorResponsibility);
    app.$(id)?.addEventListener('change', renderSupervisorResponsibility);
  });
  app.$('svAuditMore')?.addEventListener('click', showMoreSupervisorAudit);
  app.$('svReviewModal')?.addEventListener('click', (event) => {
    if (event.target === app.$('svReviewModal')) closeSupervisorReviewModal();
  });
  app.$('svBulkConfirmModal')?.addEventListener('click', (event) => {
    if (event.target === app.$('svBulkConfirmModal')) closeSupervisorBulkConfirm();
  });
  app.$('svReworkNote')?.addEventListener('input', () => setSupervisorReworkError(''));
  document.addEventListener('keydown', (event) => {
    if (app.$('svBulkConfirmModal')?.classList.contains('show')) {
      if (event.key === 'Escape') {
        closeSupervisorBulkConfirm();
      } else if (event.key === 'Tab') {
        const buttons = [app.$('svBulkConfirmCancel'), app.$('svBulkConfirmSubmit')]
          .filter((button) => button && !button.disabled);
        if (buttons.length && (event.shiftKey && document.activeElement === buttons[0] ||
          !event.shiftKey && document.activeElement === buttons[buttons.length - 1])) {
          event.preventDefault();
          (event.shiftKey ? buttons[buttons.length - 1] : buttons[0]).focus();
        }
      }
      return;
    }
    if (event.key === 'Escape' && app.$('svReviewModal')?.classList.contains('show')) {
      closeSupervisorReviewModal();
    }
  });
  loadSupervisorConsole();
});

window.loadSupervisorConsole = loadSupervisorConsole;
window.openSupervisorReviewModal = openSupervisorReviewModal;
window.closeSupervisorReviewModal = closeSupervisorReviewModal;
window.verifySupervisorOrder = verifySupervisorOrder;
window.requestSupervisorRework = requestSupervisorRework;
window.cancelSupervisorRework = cancelSupervisorRework;
window.submitSupervisorRework = submitSupervisorRework;
window.exportSupervisorCsv = exportSupervisorCsv;
window.updateSupervisorOrder = updateSupervisorOrder;
window.bulkUpdateSupervisorOrders = bulkUpdateSupervisorOrders;
window.closeSupervisorBulkConfirm = closeSupervisorBulkConfirm;
window.confirmSupervisorBulkUpdate = confirmSupervisorBulkUpdate;
