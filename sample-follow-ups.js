/* A shared order never contains a private lead ID. The link and the
   reminder live in the owner's existing leads and to-do collections. */
(function () {
  'use strict';
  function repFor(lead) {
    if (lead.distributor === 'Sysco') return lead.syscoSalesRep;
    if (lead.distributor === 'US Foods' || lead.distributor === 'USF') return lead.salesRep;
    return '';
  }
  function sharedRecipient(lead, consent) {
    return consent === true ? [lead.account,repFor(lead)].filter(Boolean).join(' · ') : '';
  }
  function reminderFields(id,order,lead,date) {
    return {id,title:'Get feedback on '+(order.product || 'Sample'),account:lead?.account || '',
      vendor:order.vendor || '',due:date,priority:'Medium',status:'New',
      notes:[lead?.account || order.requestedFor,repFor(lead || {})].filter(Boolean).join(' · ')};
  }
  if (typeof module === 'object' && module.exports) {
    module.exports = {sharedRecipient,reminderFields};
    return;
  }
  const {links, feedbackId, delivered, plusDays} = window.foodBrokerDay.model;
  const currentId = () => getCloudUser()?.id;
  const leadById = id => cards.find(card => card.id === id && !card.deletedAt);
  const leadFor = id => cards.find(card => !card.deletedAt && links(card).includes(id));
  const taskFor = id => todos.find(task => task.id === feedbackId(id));
  const orderFor = id => getUnifiedSampleOrders().find(order => order.id === id);
  const node = (tag, cls, text) => {
    const result = document.createElement(tag);
    result.className = cls;
    if (text != null) result.textContent = text;
    return result;
  };
  function action(text,cls,run) {
    const button = node('button',cls,text);
    button.type = 'button';
    button.onclick = run;
    return button;
  }

  const info = node('section','sample-lead-context');
  info.hidden = true;
  elements.sampleForm.querySelector('.sample-order-fields').before(info);
  let request = null;
  function prepare(existing,source) {
    const lead = source || (existing && leadFor(existing.id));
    request = {userId:currentId(),leadId:source?.id,requestedFor:''};
    info.replaceChildren();
    info.hidden = !lead;
    if (!lead) return;
    const rep = repFor(lead);
    const top = node('div','sample-origin');
    top.append(node('small','','Your lead'),node('strong','',lead.account),
      node('span','',[lead.distributor,rep].filter(Boolean).join(' · ')));
    info.append(top);
    if (existing) return;
    elements.sampleFormTitle.textContent = 'Request a sample';
    elements.sampleOrderedBy.value = window.foodBrokerBaseAuth.getCurrentProfile()?.display_name || '';
    const products = normalizeProducts(lead);
    const productText = p => [p.description, getLeadItemNumber(p) && getDistributorItemLabel(lead.distributor) + ' ' + getLeadItemNumber(p)].filter(Boolean).join(' · ');
    const fill = chosen => {
      const vendors = [...new Set(chosen.map(p=>p.vendor).filter(Boolean))];
      elements.sampleProduct.value = chosen.map(p => [productText(p), vendors.length > 1 && p.vendor].filter(Boolean).join(' · ')).filter(Boolean).join('\n');
      elements.sampleForm.querySelector('[name="vendor"]').value = vendors.length === 1 ? vendors[0] : '';
    };
    if (products.length > 1) {
      const label = node('label','sample-choice','Product from this lead');
      const select = node('select','');
      select.add(new Option('All products (' + products.length + ')','all'));
      products.forEach((p,i)=>select.add(new Option([productText(p),p.vendor].filter(Boolean).join(' · ') || 'Product '+(i+1),String(i))));
      const choose = () => fill(select.value === 'all' ? products : [products[Number(select.value)]]);
      if (new Set(products.map(p=>p.vendor)).size > 1) select.value = '0';
      select.onchange = choose;
      label.append(select);
      info.append(label);
      choose();
    } else fill(products);
    const permission = node('label','sample-share');
    const box = node('input','');
    box.type = 'checkbox';
    box.onchange = () => {
      request.requestedFor = sharedRecipient(lead,box.checked);
    };
    permission.append(box,document.createTextNode(rep ? 'Share account and rep on this order' : 'Share account on this order'));
    info.append(permission,node('p','','The team sees the order fields below. Lead notes and files stay private.'));
  }
  function capture() {
    if (!request || request.userId !== currentId()) throw Error('Reopen the order under the current account.');
    if (request.leadId && !leadById(request.leadId)) throw Error('The linked lead is no longer available.');
    return {...request};
  }

  function renderLinks(box) {
    const lead = leadById(box.dataset.leadSamples);
    box.replaceChildren();
    box.hidden = !lead || Boolean(lead.archivedAt);
    if (box.hidden) return;
    const linked = links(lead).map(orderFor).filter(Boolean);
    const header = node('div','linked-sample-heading');
    header.append(node('strong','',linked.length ? 'Sample orders · '+linked.length : 'Samples'),
      action('+ Request sample','sample-request',()=>openSampleForm(null,leadById(lead.id))));
    box.append(header);
    for (const order of linked) {
      const line = node('div','linked-order');
      const open = action(order.product || 'Sample order','linked-order-name',()=>openSampleForm(orderFor(order.id)));
      line.append(open,node('span','linked-status',order.status));
      const task = taskFor(order.id);
      if (task) {
        const text = task.status === 'Done' ? 'Feedback complete' : task.archivedAt ? 'Feedback archived' : 'Feedback'+(task.due?' · '+formatDate(task.due):'');
        line.append(action(text,'linked-feedback',()=>openTodoForm(taskFor(order.id))));
      } else if (delivered(order.status)) line.append(action('Schedule feedback','linked-feedback',()=>offer(order)));
      box.append(line);
    }
  }
  function mount(where,id) {
    const box = node('section','lead-samples wide');
    box.dataset.leadSamples = id;
    where.append(box);
    renderLinks(box);
  }
  function mountDetails() {
    for (const edit of elements.accountNotes.querySelectorAll('[data-edit-id]')) {
      const note = edit.closest('.account-note');
      if (note) mount(note,edit.dataset.editId);
    }
  }
  function mountEditor(card) {
    elements.form.querySelector('.lead-samples')?.remove();
    if (card && !card.archivedAt) mount(elements.form.querySelector('.products-section'),card.id);
  }
  function refreshLinks() {
    for (const box of document.querySelectorAll('dialog[open] .lead-samples')) renderLinks(box);
  }
  function linkOrder(leadId,sampleId) {
    const target = leadById(leadId);
    if (!target) return false;
    if (links(target).includes(sampleId)) return true;
    const before = cards;
    cards = cards.map(card => card.id === leadId ? {...card,sampleIds:[...links(card),sampleId]} : card);
    if (!persist()) { cards = before; return false; }
    refreshLinks();
    return true;
  }

  const prompt = node('dialog','feedback-dialog');
  prompt.setAttribute('aria-labelledby','feedback-heading');
  document.body.append(prompt);
  function show(heading,description) {
    const header = node('header','');
    const title = node('h2','',heading);
    title.id = 'feedback-heading';
    const close = action('×','day-close',()=>prompt.close());
    close.setAttribute('aria-label','Close');
    header.append(title,close);
    const message = node('p','feedback-message',description);
    const actions = node('div','feedback-choices');
    const error = node('p','feedback-error');
    error.setAttribute('role','alert');
    prompt.replaceChildren(header,message,actions,error);
    if (!prompt.open) prompt.showModal();
    return {actions,error};
  }
  function saveReminder(orderId,date,{leadId,done=false,time=''}={}) {
    const order = orderFor(orderId);
    const lead = leadId ? leadById(leadId) : leadFor(orderId);
    if (!order || !delivered(order.status) || taskFor(orderId) || (leadId && !links(lead).includes(orderId))) {
      return 'The order or reminder changed. Check it again.';
    }
    const task = normalizeTodo({...reminderFields(feedbackId(orderId),order,lead,date),dueTime:time,
      ...(done ? {status:'Done',completedAt:new Date().toISOString()} : {})});
    const before = todos;
    todos = [task,...todos];
    if (!persistTodos()) {
      todos = before;
      return 'The reminder could not be saved. Please try again.';
    }
    refreshLinks();
    renderTodoBoard();
    updateTimelineSearchSuggestions();
    if (elements.calendarDialog.open) renderCalendar();
    return '';
  }
  function offer(order) {
    const userId = currentId();
    if (!order || !userId || taskFor(order.id) || !delivered(order.status)) return;
    const lead = leadFor(order.id);
    const product = order.product || 'Sample';
    const day = TaskDates.today();
    const {actions,error} = show('When should you follow up?', [lead?.account || order.requestedFor,product].filter(Boolean).join(' · '));
    prompt.querySelector('.feedback-message').after(node('p','feedback-explain','Add a private reminder to your To-Do List.'));
    for (const days of [3,7,14]) {
      const date = plusDays(day,days);
      const button = action('', 'feedback-date', () => {
        if (currentId() !== userId) {prompt.close();return;}
        if (taskFor(order.id)) {prompt.close();return;}
        error.textContent = saveReminder(order.id,date);
        if (error.textContent) return;
        prompt.close();
        const notice = node('div','feedback-notice','Feedback reminder added for '+formatDate(date));
        notice.setAttribute('role','status');
        const parent = document.activeElement?.closest('dialog[open]') || document.querySelector('dialog:modal') || document.body;
        parent.querySelector('.feedback-notice')?.remove();
        parent.append(notice);
        setTimeout(()=>notice.remove(),4000);
      });
      button.append(node('strong','',days+' days'),node('small','',formatDate(date)));
      actions.append(button);
    }
    prompt.append(action('Not now','feedback-skip',()=>prompt.close()));
    actions.querySelector('button').focus();
  }
  function saved(order,previous,context) {
    if (!context?.userId || context.userId !== currentId()) return;
    const done = () => {
      refreshLinks();
      window.foodBrokerDay.refresh();
      if (delivered(order.status) && !delivered(previous?.status)) offer(order);
    };
    if (context.leadId && !linkOrder(context.leadId,order.id)) {
      const {actions,error} = show('Order saved, lead link pending','Your sample is already in the tracker. Retry the link without creating another order.');
      actions.append(action('Retry link','sample-request',()=>{
        if (context.userId !== currentId()) {prompt.close();return;}
        if (!linkOrder(context.leadId,order.id)) {error.textContent='The lead link could not be saved.';return;}
        prompt.close();
        done();
      }));
      return;
    }
    done();
  }
  window.addEventListener('foodbrokerbase:workspace-leaving',()=>{request=null;prompt.close();prompt.replaceChildren();info.replaceChildren();});
  window.leadSampleFlow = {prepare,capture,mountDetails,mountEditor,refreshLinks,saved,offer,saveReminder};
})();
