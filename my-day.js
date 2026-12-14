/* One daily view over the existing collections. No additional sync queue. */
(function () {
  'use strict';

  function dueOn(date) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
    const parsed = new Date(date + 'T12:00:00Z');
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0,10) === date;
  }
  const finished = status => ['Done', 'Completed', 'Canceled', 'Cancelled'].includes(status);
  const visible = item => !item.archivedAt && !item.deletedAt && !finished(item.status);
  const delivered = status => status === 'Delivered' || status === 'Delivered / Shown';
  const feedbackId = sampleId => 'sample-feedback-' + sampleId;
  const links = lead => Array.isArray(lead?.sampleIds) ? lead.sampleIds : [];
  function plusDays(day, days) {
    const date = new Date(day + 'T12:00:00Z');
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
  }
  function clockMinutes(text) {
    const match = /^(\d{1,2}):(\d{2})\s*(am|pm)?$/i.exec(String(text || '').trim());
    if (!match) return 1440;
    const hour = Number(match[1]);
    if (Number(match[2]) > 59 || (match[3] ? hour < 1 || hour > 12 : hour > 23)) return 1440;
    return 60 * (match[3] ? hour % 12 + (/pm/i.test(match[3]) ? 12 : 0) : hour) + Number(match[2]);
  }
  function displayTime(text) {
    const minutes = clockMinutes(text);
    if (minutes === 1440) return '';
    const hours = Math.floor(minutes / 60);
    return (hours % 12 || 12) + ':' + String(minutes % 60).padStart(2,'0') + (hours < 12 ? ' AM' : ' PM');
  }
  // Only change the reminder fields. In particular, finishing a lead follow-up
  // leaves the lead in its current pipeline stage.
  function followUpChanges(item, record, day, schedule) {
    if (!record || record.id !== item.id || !visible(record) || record.due !== item.date) return null;
    if (item.type === 'lead') return {due:schedule?.date || ''};
    if (item.type !== 'task' || record.dueTime !== item.time) return null;
    if (!schedule) return {status:'Done',completedAt:record.completedAt || new Date().toISOString()};
    const changes = {due:schedule.date,dueTime:schedule.time};
    // Move a pin with its task. A future pin also defers an important task
    // without removing its priority or hiding unrelated important tasks.
    if (record.myDay === day || (record.priority === 'High' && schedule.date > day)) {
      changes.myDay = schedule.date;
    }
    return changes;
  }
  function dayItems({day, leads, tasks, visits, orders, selectedVisits}) {
    const items = [];
    const due = date => dueOn(date) && date <= day;
    const add = (group, type, id, title, detail, date, time, extra) => {
      items.push({group, type, id, title, detail:detail.filter(Boolean).join(' · '), date, time,
        overdue:!!(due(date) && date < day), ...extra});
    };
    const owners = new Map();
    for (const lead of leads) {
      if (!visible(lead)) continue;
      for (const id of links(lead)) owners.set(id,lead);
      if (due(lead.due)) add('leads','lead',lead.id,lead.account || 'Untitled lead',
        [lead.status,lead.distributor],lead.due,'',{important:lead.priority === 'High'});
    }
    for (const task of tasks) {
      const deferred = task.myDay === task.due && task.due > day;
      if (!visible(task) || !(due(task.due) || task.myDay === day || (task.priority === 'High' && !deferred))) continue;
      add('tasks','task',task.id,task.title || 'Untitled task',
        [task.account, task.myDay === day ? 'Picked for today' : '', task.priority === 'High' && dueOn(task.due) ? 'Important' : ''],
        task.due,task.dueTime,{important:task.priority === 'High'});
    }
    for (const visit of visits) {
      if (!visible(visit)) continue;
      const calls = (visit.calls || []).filter(call => visible(call) && call.date === day);
      const scope = visit.type === 'personal' ? '' : 'Team';
      for (const call of calls) {
        add('schedule','call',call.id,call.operatorName || call.title || call.appointmentType || 'Appointment',
          [visit.name,call.location || visit.location,scope],day,call.startTime,{visitId:visit.id});
      }
      const selected = selectedVisits.get(visit.id);
      if (!calls.length && (selected || visit.type === 'personal' || ['foodshow','testkitchen'].includes(visit.type))
          && due(visit.startDate) && (visit.endDate || visit.startDate) >= day) {
        add('schedule','visit',visit.id,selected || visit.name || 'Visit',[visit.location,scope],day,visit.startTime);
      }
    }
    const taskIds = new Set(tasks.map(t => t.id));
    for (const order of orders) {
      if (order.deletedAt) continue;
      const lead = owners.get(order.id);
      if (delivered(order.status)) {
        if (lead && !taskIds.has(feedbackId(order.id))) add('samples','feedback',order.id,lead.account,
          ['Schedule feedback',order.product],'','',{leadId:lead.id});
      } else if (visible(order) && order.status !== 'Received' && due(order.expected)) {
        add('samples','sample',order.id,order.product || 'Sample order',
          [lead?.account || order.requestedFor, order.isDot || order._dotId ? 'DOT' : 'Team sample',order.status],order.expected,'');
      }
    }
    return items.sort((a,b) => Number(b.overdue) - Number(a.overdue) ||
      (a.date || '9999').localeCompare(b.date || '9999') || clockMinutes(a.time) - clockMinutes(b.time) ||
      Number(!!b.important) - Number(!!a.important) || String(a.title).localeCompare(String(b.title)));
  }

  const model = {dayItems, plusDays, delivered, feedbackId, links, displayTime, followUpChanges};
  if (typeof module === 'object' && module.exports) { module.exports = model; return; }

  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  };
  const icon = name => {
    const img = el('img','day-icon');
    img.alt = '';
    img.src = 'task-icons/' + name + '.svg';
    return img;
  };
  const groups = [
    ['all','All','sun'],['overdue','Overdue','bell'],['schedule','Schedule','calendar-event'],
    ['leads','Leads','file-earmark'],['tasks','To-dos','list-task'],['samples','Samples','box-seam']
  ];
  const listGroups = [['overdue','Overdue'],['schedule','Today’s schedule'],['leads','Lead follow-ups'],
    ['tasks','Due & important to-dos'],['samples','Samples & feedback']];
  const dialog = el('dialog','day-panel');
  dialog.id = 'myDayDialog';
  dialog.setAttribute('aria-labelledby','day-title');
  dialog.innerHTML = '<header class="day-header"><div><p id="day-date"></p><h2 id="day-title">My Day</h2></div>' +
    '<button type="button" class="day-close" aria-label="Close My Day" autofocus>×</button></header>' +
    '<nav class="day-tabs" aria-label="Filter My Day"></nav><section class="day-body" aria-label="Daily agenda"></section>' +
    '<footer class="day-footer"><div role="status"><strong class="day-result"></strong><span class="day-total"></span></div>' +
    '<button type="button" data-day-calendar>Open calendar</button></footer>';
  document.body.append(dialog);
  const tabs = dialog.querySelector('.day-tabs'), body = dialog.querySelector('.day-body');
  let filter = 'all', shownDay = '';
  const shortDate = new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',timeZone:'UTC'});
  const longDate = new Intl.DateTimeFormat('en-US',{weekday:'long',month:'long',day:'numeric',timeZone:'UTC'});
  const labels = {lead:'Lead', task:'To-do', visit:'Visit', call:'Appointment', sample:'Sample', feedback:'Feedback'};
  function matches(item,key) {
    return key === 'all' || (key === 'overdue' ? item.overdue : item.group === key);
  }
  function openItem(item) {
    const byId = record => record.id === item.id;
    if (item.type === 'lead') {
      const lead = cards.find(byId);
      if (lead) openForm(lead);
    } else if (item.type === 'task') {
      const task = todos.find(byId);
      if (task) openTodoForm(task);
    } else if (item.type === 'sample' || item.type === 'feedback') {
      const order = getUnifiedSampleOrders().find(byId);
      if (order) {
        if (item.type === 'feedback') window.leadSampleFlow.offer(order);
        else openSampleForm(order);
      }
    } else if (item.type === 'call') openMarketCallEditor(item.visitId,item.id);
    else {
      const visit = marketVisits.find(byId);
      if (visit) {
        dialog.close();
        activeMarketType = visit.type;
        elements.marketSearch.value = '';
        activeMarketView = 'list';
        openMarketVisitsWindow();
        openMarketVisitDetail(visit.id);
      }
    }
  }
  const result = dialog.querySelector('.day-result');
  let noticeTimer;
  function announce(message,failed=false) {
    clearTimeout(noticeTimer);
    result.textContent = message;
    result.classList.toggle('is-error',failed);
    if (message && !failed) noticeTimer = setTimeout(()=>{result.textContent='';},5000);
  }
  function saveFollowUp(item,userId,schedule) {
    const day = TaskDates.today();
    if (!dialog.open || !userId || userId !== getCloudUser()?.id || userId !== cloudSyncUserId || !cloudSyncReady) {
      return 'Wait for your workspace to load, then try again.';
    }
    if (schedule && (!dueOn(schedule.date) || schedule.date < day)) return 'Choose today or a later date.';
    const changed = 'This follow-up changed. Check My Day again.';
    if (item.type === 'feedback') {
      const lead = cards.find(c=>c.id===item.leadId);
      if (!lead || !visible(lead)) return changed;
      return window.leadSampleFlow.saveReminder(item.id,schedule?.date || day,
        {leadId:item.leadId,done:!schedule,time:schedule?.time});
    }
    const isLead = item.type === 'lead';
    const before = isLead ? cards : todos;
    const current = before.find(record=>record.id===item.id);
    const changes = followUpChanges(item,current,day,schedule);
    if (!changes) return changed;
    const next = before.map(record=>record===current ? {...current,...changes} : record);
    if (isLead) cards = next;
    else todos = next;
    if (!(isLead ? persist() : persistTodos())) {
      if (isLead) cards = before;
      else todos = before;
      return 'Could not save this follow-up. Please try again.';
    }
    if (isLead) render();
    else {
      renderTodoBoard();
      updateTimelineSearchSuggestions();
      window.leadSampleFlow?.refreshLinks();
    }
    if (elements.calendarDialog.open) renderCalendar();
    return '';
  }
  function reschedule(item,userId) {
    const picker = el('dialog','feedback-dialog day-scheduler');
    picker.setAttribute('aria-labelledby','day-schedule-title');
    picker.setAttribute('aria-describedby','day-schedule-item');
    picker.innerHTML = '<header><h2 id="day-schedule-title">Reschedule</h2>' +
      '<button type="button" class="day-close" aria-label="Close">×</button></header>' +
      '<p class="feedback-message" id="day-schedule-item"></p><form>' +
      '<div class="day-fields"><label>Date<input type="date" required autofocus></label>' +
      '<label>Time (optional)<input type="time"></label></div>' +
      '<div class="day-shortcuts"></div><p class="feedback-error" role="alert"></p>' +
      '<div class="day-actions"><button type="button">Cancel</button><button type="submit" class="day-primary">Save</button></div></form>';
    picker.querySelector('.feedback-message').textContent = item.title + (item.type==='feedback'?' · '+item.detail:'');
    const date = picker.querySelector('input[type=date]'), time = picker.querySelector('input[type=time]');
    const day = TaskDates.today();
    date.min = day;
    date.value = item.date > day ? item.date : plusDays(day,1);
    time.value = item.time || '';
    if (item.type === 'lead') time.parentElement.remove();
    for (const [days,label] of [[0,'Today'],[1,'Tomorrow'],[7,'In 1 week']]) {
      const choice = el('button','',label);
      choice.type = 'button';
      choice.onclick = () => {date.value = plusDays(TaskDates.today(),days);};
      picker.querySelector('.day-shortcuts').append(choice);
    }
    picker.querySelector('.day-close').onclick = picker.querySelector('.day-actions button').onclick = () => picker.close();
    picker.onclose = () => picker.remove();
    picker.querySelector('form').onsubmit = event => {
      event.preventDefault();
      const error = saveFollowUp(item,userId,{date:date.value,time:time.value});
      if (error) {picker.querySelector('.feedback-error').textContent = error;return;}
      picker.close();
      announce('Scheduled for '+formatDate(date.value)+(time.value?' at '+displayTime(time.value):'')+'.');
    };
    dialog.append(picker);
    picker.showModal();
  }
  function row(item) {
    const entry = el('div','day-entry');
    const button = el('button','day-row');
    button.type = 'button';
    button.dataset.kind = item.type;
    button.dataset.record = item.id;
    const description = el('span','day-description');
    description.append(el('strong','',item.title));
    if (item.detail) description.append(el('small','',item.detail));
    const tag = el('span','day-type day-type-' + item.group,labels[item.type]);
    const date = dueOn(item.date) ? item.date === shownDay ? 'Today' : shortDate.format(new Date(item.date+'T12:00:00Z')) : '';
    const time = item.date === shownDay ? displayTime(item.time) || date : date;
    const when = el('span','day-when'+(item.overdue?' is-late':''),item.type === 'feedback' ? 'Choose date' : time || (item.important ? 'Important' : 'My Day'));
    const chevron = el('span','day-chevron','›');
    chevron.setAttribute('aria-hidden','true');
    button.append(tag,description,when,chevron);
    button.onclick = () => openItem(item);
    entry.append(button);
    if (['lead','task','feedback'].includes(item.type)) {
      const userId = getCloudUser()?.id;
      const actions = el('div','day-actions');
      const done = el('button','day-primary','Mark done'), move = el('button','','Reschedule');
      done.type = move.type = 'button';
      done.dataset.dayAction = 'done';
      move.dataset.dayAction = 'reschedule';
      done.setAttribute('aria-label','Mark done for '+item.title);
      if (item.type === 'lead') done.title = 'Complete this follow-up and keep the lead open';
      move.setAttribute('aria-label','Reschedule for '+item.title);
      move.setAttribute('aria-haspopup','dialog');
      done.onclick = () => {
        const error = saveFollowUp(item,userId);
        refresh();
        announce(error || (item.type==='lead'?'Follow-up done. Lead stays open.':'Marked done.'),!!error);
      };
      move.onclick = () => reschedule(item,userId);
      actions.append(done,move);
      entry.append(actions);
    }
    return entry;
  }
  for (const [key,label,symbol] of groups) {
    const button = el('button','day-filter');
    button.type = 'button';
    button.dataset.dayFilter = key;
    button.append(icon(symbol),el('span','',label),el('b',''));
    button.onclick = () => {filter = key; body.scrollTop = 0; refresh();};
    tabs.append(button);
  }
  function refresh() {
    if (!dialog.open) return;
    shownDay = TaskDates.today();
    const items = dayItems({day:shownDay,leads:cards,tasks:todos,visits:marketVisits,orders:getUnifiedSampleOrders(),
      selectedVisits:new Map(getPersonalCalendarVisits(shownDay).map(v=>[v.id,v.title]))});
    dialog.querySelector('#day-date').textContent = longDate.format(new Date(shownDay+'T12:00:00Z'));
    for (const button of tabs.children) {
      button.setAttribute('aria-pressed',String(filter === button.dataset.dayFilter));
      button.querySelector('b').textContent = items.filter(i=>matches(i,button.dataset.dayFilter)).length;
    }
    const selected = items.filter(i=>matches(i,filter));
    const active = document.activeElement;
    const focused = active?.closest('.day-entry')?.querySelector('.day-row');
    const index = focused ? Array.from(body.querySelectorAll('.day-row')).indexOf(focused) : -1;
    const top = body.scrollTop;
    const fragment = document.createDocumentFragment();
    for (const [key,label] of listGroups) {
      const entries = selected.filter(i => (i.overdue ? 'overdue' : i.group) === key);
      if (!entries.length) continue;
      const section = el('section','day-group day-group-'+key);
      section.append(el('h3','',label+' · '+entries.length),...entries.map(row));
      fragment.append(section);
    }
    if (!selected.length) {
      const empty = el('div','day-empty');
      empty.append(icon('check-circle'),el('h3','',filter==='overdue'?'Nothing overdue':'You’re all caught up'),
        el('p','',filter==='all'?'Nothing needs your attention today.':'No items in this view today.'));
      fragment.append(empty);
    }
    body.replaceChildren(fragment);
    body.scrollTop = top;
    if (focused) {
      const rows = Array.from(body.querySelectorAll('.day-row'));
      const same = rows.find(b=>b.dataset.kind===focused.dataset.kind && b.dataset.record===focused.dataset.record);
      const action = same && active.dataset.dayAction && same.parentElement.querySelector('[data-day-action="'+active.dataset.dayAction+'"]');
      (action || same || rows[Math.min(index,rows.length-1)] || tabs.querySelector('[aria-pressed=true]')).focus({preventScroll:true});
    }
    dialog.querySelector('.day-total').textContent = selected.length + (selected.length===1?' item':' items') + ' · Alaska time';
  }
  function open() {
    if (dialog.open) return;
    filter = 'all';
    announce('');
    dialog.showModal();
    refresh();
    body.scrollTop = 0;
  }
  dialog.querySelector('.day-close').onclick = () => dialog.close();
  dialog.querySelector('[data-day-calendar]').onclick = () => {dialog.close();openCalendarWindow();};
  document.querySelectorAll('.topbar .utility-actions > .login-action').forEach(profile => {
    const button = el('button','ghost-action day-open');
    button.type = 'button';
    button.setAttribute('aria-haspopup','dialog');
    button.setAttribute('aria-controls',dialog.id);
    button.append(icon('sun'),el('span','','My Day'));
    button.onclick = open;
    profile.before(button);
  });
  document.addEventListener('close',event => {if (event.target !== dialog && dialog.open) refresh();},true);
  const midnight = () => {if (dialog.open && TaskDates.today() !== shownDay) refresh();};
  window.addEventListener('focus',midnight);
  setInterval(midnight,60000);
  window.addEventListener('foodbrokerbase:workspace-leaving',()=>{
    dialog.querySelector('.day-scheduler[open]')?.close();
    dialog.close();
    body.replaceChildren();
    announce('');
  });
  window.foodBrokerDay = {refresh,open,model};
})();
