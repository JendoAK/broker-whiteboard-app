"use strict";

function contactCommunicationFields(person) {
  if (Object.hasOwn(person, 'email') || Object.hasOwn(person, 'phone')) {
    const email = String(person.email || '').trim(), phone = String(person.phone || '').trim();
    return {email, phone, contact:[email,phone].filter(Boolean).join(' · ')};
  }
  const legacy = String(person.contact || '').trim();
  const email = (legacy.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i) || [''])[0];
  const phone = legacy.replace(email, '').replace(/^[\s·|,;]+|[\s·|,;]+$/g, '');
  return {email, phone, contact:legacy};
}
function attachContactValueSuggestions(form) {
  const defaults = {organization:['US Foods','Sysco','Quality Sales','Pierce Cartwright'],role:['Sales rep','Regional Manager','Category Manager','District Manager','Chef','Owner','Buyer']};
  for (const key of ['organization','role']) {
    const input = form.querySelector('[name="' + key + '"]');
    if (!input) continue;
    const values = new Map();
    [...defaults[key], ...getPeopleDirectory().map(person => person[key])].forEach(value => { if (value?.trim()) values.set(value.trim().toLowerCase(),value.trim()); });
    const list = document.createElement('datalist'); list.id = 'contact-options-' + crypto.randomUUID();
    list.innerHTML = [...values.values()].sort((a,b)=>a.localeCompare(b)).map(value => '<option value="' + escapeAttribute(value) + '"></option>').join('');
    input.after(list);
    bindSuggestionList(input, list.id);
    input.placeholder = 'Choose or type a new ' + (key === 'organization' ? 'company' : 'role');
  }
}
function peopleContactKey(person) {
  const model=window.foodBrokerContactDirectory;
  return !String(person.name || '').trim() && model.isSchool(person) && model.schoolName(person) ? JSON.stringify(['school-details',normalizeOperatorKey(model.schoolName(person))]) : kitchenPersonKey(person);
}
function peopleContactDisplayName(person) { return person.name || window.foodBrokerContactDirectory.schoolName(person) || 'School details'; }
function normalizePeopleContact(person) {
  person = { ...person, name: typeof person.name === 'string' && person.name !== '[object Object]' ? person.name : '' };
  const base = normalizeEventAttendee(person);
  return { ...base, ...window.foodBrokerContactDirectory.normalizeContact(person), id:base.id, ...contactCommunicationFields(person), name: correctPeteName(person.name || ''),
    previousNames: Array.isArray(person.previousNames) ? person.previousNames : [],
    updatedAt: person.updatedAt || '', archivedAt: person.archivedAt || '' };
}
function correctPeteName(value) { return String(value).replace(/\bPete\s+McCeneny\b/gi, 'Pete McEnaney'); }
function loadPeopleContacts() {
  try { return JSON.parse(localStorage.getItem('broker-whiteboard-people-contacts') || '[]').map(normalizePeopleContact); } catch { return []; }
}
function rememberPeopleContact(person) {
  person = {...person, ...contactCommunicationFields(person)};
  const existing = peopleContacts.find(item => peopleContactKey(item) === peopleContactKey(person));
  const next = normalizePeopleContact({ ...existing, ...person, id: existing?.id || crypto.randomUUID(), updatedAt: new Date().toISOString() });
  commitPeopleContacts(existing ? peopleContacts.map(item => item.id === existing.id ? next : item) : [...peopleContacts,next]);
}
function commitPeopleContacts(next) {
  const previous = peopleContacts;
  peopleContacts = next;
  try { persistPeopleContacts(); }
  catch (error) { peopleContacts = previous; throw error; }
}
function persistPeopleContacts() {
  writeLocalSection(peopleContactsStorageKey, peopleContacts);
  scheduleCloudSave(peopleContactsStorageKey);
  renderPeopleContacts();
}
function isSalesRepFor(person, group) {
  const explicit = [person.category,...(person.groups || [])].some(value=>/^sales\s+rep(?:resentative)?s?$/i.test(String(value || '').trim()));
  return (explicit || /\bsales\s+rep(?:resentative)?\b/i.test(person.role)) &&
    (group === 'all' || contactMatchesFilter(person.organization ? {organization:person.organization} : person, group));
}

function matchingSalesReps(value, repGroup) {
  const names = normalizeStringList(value);
  if (!names.length) return '';
  const reps = new Set(getPeopleDirectory({repGroup}).map(person => normalizeOperatorKey(person.name)));
  return names.filter(name => reps.delete(normalizeOperatorKey(name))).join(', ');
}

function leadRepsFromNames(names, distributor) {
  return {
    salesRep: distributor === 'US Foods' ? matchingSalesReps(names, 'usfoods') : '',
    syscoSalesRep: distributor === 'Sysco' ? matchingSalesReps(names, 'sysco') : ''
  };
}

function getPeopleDirectory({repGroup, contactRole, vendor} = {}) {
  const scoped = repGroup || contactRole;
  const vendorKey = name => normalizeOperatorKey(window.foodBrokerVendors.canonical(name));
  const selectedVendor = vendor && vendorKey(vendor);
  const matchesField = person => {
    if (repGroup) return isSalesRepFor(person, repGroup);
    if (selectedVendor && vendorKey(person.organization) !== selectedVendor) return false;
    if (contactRole === 'regional') return contactMatchesFilter(person, 'regional');
    if (contactRole === 'vendor') return Boolean(selectedVendor) || ['Vendor','Regional Managers'].includes(person.category) || /^vendor contact$/i.test(person.role);
    return true;
  };
  const result = new Map();
  const deleted = peopleContacts.filter(person => person.archivedAt);
  const add = value => {
    if (!value) return;
    const person = normalizePeopleContact(value);
    if ((!person.name.trim() && !(window.foodBrokerContactDirectory.isSchool(person) && window.foodBrokerContactDirectory.schoolName(person))) || person.archivedAt) return;
    const key = peopleContactKey(person);
    if (deleted.some(item => peopleContactKey(item) === key || (!person.organization && person.name.trim() && normalizeOperatorKey(item.name) === normalizeOperatorKey(person.name)))) return;
    if (!result.has(key)) result.set(key, person);
  };
  const assigned = [], visitors = [], callContacts = [], attendees = [];
  const addAssignedRep = (name, organization) => assigned.push({ name, organization, role: 'Sales rep', category: 'Distributor' });
  peopleContacts.forEach(add);
  addAssignedRep('Pete McEnaney', 'Sysco');
  addressBook.filter(entry => !entry.archivedAt).forEach(entry => {
    normalizeStringList(entry.usfSalesRep).forEach(name => addAssignedRep(name, 'US Foods'));
    normalizeStringList(entry.syscoSalesRep).forEach(name => addAssignedRep(name, 'Sysco'));
    for (const contact of [entry.primaryContact,entry.secondaryContact,...(entry.contacts || [])]) {
      // An empty operator slot isn't a school contact just because the
      // operation has "School" in its name. Keep actual school-only details.
      if (!contact || !(contact.extraFields?.length || [contact.name,contact.role,contact.email,contact.phone,
        contact.schoolName,contact.address,contact.website,contact.location,contact.notes].some(value=>String(value || '').trim()))) continue;
      add({...contact,organization:entry.operation,contact:[contact.email,contact.phone].filter(Boolean).join(' · '),category:'Operator / Restaurant'});
    }
  });
  marketVisits.forEach(visit => {
    visit.attendees.forEach(add);
    if (visit.visitorName) visitors.push({ name: visit.visitorName, organization: visit.vendor, role: 'Regional manager', category: 'Vendor' });
    visit.calls.filter(call => call.manufacturerContact).forEach(call => callContacts.push({name:call.manufacturerContact,organization:visit.vendor,category:'Vendor',role:'Vendor contact'}));
    visit.salesReps.forEach(name => addAssignedRep(name, ''));
    // Call attendance is mixed. An attendee's name alone doesn't establish a sales role.
    if (!scoped) visit.calls.flatMap(call => call.salesReps).forEach(name => attendees.push({name,category:'Other'}));
  });
  cards.forEach(card => {
    normalizeStringList(card.salesRep).forEach(name => addAssignedRep(name, 'US Foods'));
    normalizeStringList(card.syscoSalesRep).forEach(name => addAssignedRep(name, 'Sysco'));
  });
  // Use the same evidence for the directory and the pickers. Saved roles take
  // precedence over free text, and a visit's manager outranks a call contact.
  const knownNames = new Set(peopleContacts.map(person=>normalizeOperatorKey(person.name)));
  for (const person of result.values()) knownNames.add(normalizeOperatorKey(person.name));
  for (const person of [...visitors,...assigned,...callContacts,...attendees]) {
    if (!knownNames.has(normalizeOperatorKey(person.name))) add(person);
  }
  const known = new Set([...result.values()].filter(p=>p.organization).map(p=>normalizeOperatorKey(p.name)));
  return [...result.values()].filter(p=>p.organization || p.schoolName || !known.has(normalizeOperatorKey(p.name)))
    .filter(matchesField).sort((a,b)=>a.name.localeCompare(b.name));
}

let activeContactFilter = 'all';
function isSchoolContact(person) {
  return window.foodBrokerContactDirectory.isSchool(person);
}
function contactMatchesFilter(person, filter = activeContactFilter) {
  if (filter === 'sales') return isSalesRepFor(person,'all');
  if (filter.startsWith('category:')) return contactEditorCategory(person)===filter.slice(9);
  if (filter === 'regional' && [person.category,...(person.groups || []),person.role].some(value=>
    /^regional\s+(?:sales\s+)?(?:mgr\.?|managers?)$/i.test(String(value || '').trim()))) return true;
  return window.foodBrokerContactDirectory.matchesGroup(person,filter);
}
function renderContactActions(person) {
  return `<div class="contact-card-actions"><button class="contact-icon-action" type="button" data-edit-person-key="${escapeAttribute(peopleContactKey(person))}" aria-label="Edit ${escapeAttribute(peopleContactDisplayName(person))}" title="Edit contact">${icons.edit}</button><button type="button" class="contact-icon-action contact-delete" data-delete-person-key="${escapeAttribute(peopleContactKey(person))}" aria-label="Delete ${escapeAttribute(peopleContactDisplayName(person))}" title="Delete contact">${icons.trash}</button></div>`;
}
let peopleContactViewDialog = null;
function closePeopleContactView() {
  const dialog = peopleContactViewDialog;
  peopleContactViewDialog = null;
  if (!dialog) return;
  if (dialog.open) dialog.close();
  dialog.replaceChildren();
  dialog.remove();
}
function renderContactViewFields(fields = []) {
  return fields.length ? '<dl class="contact-detail-list">'+fields.map(field=>'<div><dt>'+escapeHtml(field.label)+'</dt><dd>'+escapeHtml(String(field.value))+'</dd></div>').join('')+'</dl>' : '';
}
function renderContactCommunication(person) {
  const values = [['Email',person.email],['Phone',person.phone]];
  return values.filter(([,value])=>value).map(([label,value])=>{
    const email=label==='Email' && /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(value);
    const phone=label==='Phone' && /^[+\d() .-]+$/.test(value) && value.replace(/\D/g,'').length>=7;
    const link=email?'mailto:'+encodeURIComponent(value):phone?'tel:'+value.replace(/[^+\d]/g,''):'';
    const shown=link?'<a href="'+escapeAttribute(link)+'">'+escapeHtml(value)+'</a>':escapeHtml(value);
    return '<div><span>'+escapeHtml(label)+'</span><strong>'+shown+'</strong></div>';
  }).join('');
}
// A school-only import and a second card can share a name and email.
// Keep both editable, but count the person only once within that school.
function schoolDirectory(directory) {
  return window.foodBrokerContactDirectory.groupSchools(directory).map(group=>{
    const seen = new Set(), contacts = [], additional = [];
    for (const person of group.contacts) {
      const name = normalizeOperatorKey(person.name), email = normalizeOperatorKey(person.email);
      const key = name && email && JSON.stringify([name,email]);
      if (key && seen.has(key)) {
        additional.push(person);
        continue;
      }
      if (key) seen.add(key);
      contacts.push(person);
    }
    return {...group,contacts,additional};
  });
}
function openPeopleContactView(key,school = false) {
  const model=window.foodBrokerContactDirectory,directory=getPeopleDirectory();
  const group=school?schoolDirectory(directory).find(item=>item.key===key):null;
  const person=school?null:directory.find(item=>peopleContactKey(item)===key);
  const people=group?[...group.contacts,...group.additional]:person?[person]:[];
  if (!people.length) return;
  closePeopleContactView();
  const title=group?group.name:peopleContactDisplayName(person),view=model.presentation(people,{title});
  const dialog=createVisitDialog(title);dialog.classList.add('contact-view-dialog');dialog.dataset.peopleContactView='true';peopleContactViewDialog=dialog;
  const body=dialog.querySelector('[data-visit-entry-body]');
  dialog.setAttribute('aria-label',title);
  const category = school?'School':contactEditorCategory(person);
  const heading = school?'School contacts':contactCategories.find(([key])=>key===category)?.[1] || category;
  body.innerHTML = '<div class="contact-view-intro"><span>'+escapeHtml(heading && heading!=='Other'?heading:'Contact')+'</span>' +
    (school?'<p>'+group.contacts.length+' contact'+(group.contacts.length===1?'':'s')+'</p>':'')+'</div>' +
    '<div class="contact-view-people">'+view.people.map((item,index)=>{
      const p = item.person;
      const company = item.fields.find(field=>field.label==='Organization');
      const role = p.role || (p.category==='Regional Managers'?'Regional manager':p.category==='Sales rep'?'Sales rep':'');
      const communication = renderContactCommunication(p);
      const territory = !school && ['Regional Managers','Sales rep'].includes(contactEditorCategory(p));
      const details = item.fields.filter(field=>field!==company);
      const secondary = territory ? details.filter(field=>['Address','Website','Groups'].includes(field.label)) : [];
      const primary = details.filter(field=>!secondary.includes(field)).map(field=>
        territory && field.label==='Location' ? {...field,label:'Territory / region'} : field);
      const card = '<article class="contact-view-person"><header><div>' +
        (school?'<h3>'+escapeHtml(peopleContactDisplayName(p))+'</h3>':'') +
        (role?'<p class="contact-view-role">'+escapeHtml(role)+'</p>':'') +
        (company?'<p class="contact-view-company">'+escapeHtml(company.value)+'</p>':'') +
        '</div>'+renderContactActions(p)+'</header>' +
        (communication?'<div class="contact-view-communication">'+communication+'</div>':'') +
        renderContactViewFields(primary) +
        (secondary.length?'<details class="contact-view-more"><summary>Additional details</summary>'+renderContactViewFields(secondary)+'</details>':'')+'</article>';
      return group && index>=group.contacts.length ?
        '<details class="contact-view-more"><summary>Additional record for '+escapeHtml(peopleContactDisplayName(p))+'</summary>'+card+'</details>' : card;
    }).join('')+'</div>' +
    (view.fields.length?'<section class="contact-view-common"><h3>'+(school?'School details':'Additional details')+'</h3>'+renderContactViewFields(view.fields)+'</section>':'') +
    (view.sources.length?'<div class="contact-view-import"><button type="button" class="ghost-action" data-contact-import-toggle aria-expanded="false">Import details</button><div data-contact-import-details hidden>'+renderContactViewFields(view.sources)+'</div></div>':'') +
    '<div class="contact-view-footer"><button type="button" class="ghost-action" data-contact-view-close>Close</button></div>';
  body.querySelector('[data-contact-view-close]').onclick=closePeopleContactView;
  body.querySelector('[data-contact-import-toggle]')?.addEventListener('click',event=>{
    const open=event.currentTarget.getAttribute('aria-expanded')!=='true';
    event.currentTarget.setAttribute('aria-expanded',String(open));
    body.querySelector('[data-contact-import-details]').hidden=!open;
  });
  body.querySelectorAll('[data-edit-person-key]').forEach(button=>button.onclick=()=>{
    const selected=getPeopleDirectory().find(item=>peopleContactKey(item)===button.dataset.editPersonKey);
    closePeopleContactView();if(selected)openPeopleContactForm(selected);
  });
  body.querySelectorAll('[data-delete-person-key]').forEach(button=>button.onclick=()=>{
    const selected=button.dataset.deletePersonKey;
    deletePeopleContact(selected);
    if(!getPeopleDirectory().some(item=>peopleContactKey(item)===selected))closePeopleContactView();
  });
  dialog.addEventListener('close',()=>{if(peopleContactViewDialog===dialog)peopleContactViewDialog=null;dialog.replaceChildren();dialog.remove();});
  dialog.showModal();
}
window.addEventListener('foodbrokerbase:workspace-leaving',closePeopleContactView,true);
function renderContactGroupButtons(directory) {
  const toolbar=document.querySelector('.contact-filter-buttons');
  if(!toolbar)return;
  toolbar.querySelectorAll('[data-contact-custom]').forEach(button=>button.remove());
  const known=new Set([...toolbar.querySelectorAll('[data-contact-filter]')].map(button=>normalizeOperatorKey(button.textContent)));
  known.add('our team');known.add('distributor');known.add('vendor');known.add('operator / restaurant');known.add('other');known.add('sales rep');
  const groups=new Map();
  const types = new Set(directory.map(contactEditorCategory));
  for (const [value,label] of contactCategories) {
    if (!['Vendor','Distributor','Operator / Restaurant','Other'].includes(value) || !types.has(value)) continue;
    const button=document.createElement('button');
    button.type='button';
    button.dataset.contactFilter='category:'+value;
    button.dataset.contactCustom='true';
    button.textContent=label;
    toolbar.append(button);
  }
  directory.forEach(person=>[...(person.groups || []),person.category].filter(Boolean).forEach(group=>{const key=normalizeOperatorKey(group);if(!known.has(key))groups.set(key,group);}));
  [...groups.values()].sort((a,b)=>a.localeCompare(b)).forEach(group=>{const button=document.createElement('button');button.type='button';button.dataset.contactFilter='group:'+group;button.dataset.contactCustom='true';button.textContent=group;button.setAttribute('aria-pressed',String(button.dataset.contactFilter===activeContactFilter));toolbar.append(button);});
}
function renderPeopleContacts() {
  const panel=document.querySelector('#peopleContactsPanel');
  if(!panel)return;
  const query=normalizeOperatorKey(document.querySelector('#peopleContactSearch')?.value || '');
  const directory=getPeopleDirectory(),model=window.foodBrokerContactDirectory;
  renderContactGroupButtons(directory);
  const savedOperators = new Set(peopleContacts.filter(p=>p.category==='Operator / Restaurant').map(p=>p.id));
  const people=directory.filter(person=>person.category!=='Operator / Restaurant' || savedOperators.has(person.id) ||
    isSchoolContact(person) || activeContactFilter==='category:Operator / Restaurant')
    .filter(person=>contactMatchesFilter(person))
    .filter(person=>normalizeOperatorKey(model.searchText(person)).includes(query));
  document.querySelectorAll('[data-contact-filter]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.contactFilter===activeContactFilter)));
  const schools=schoolDirectory(people),fullSchools=new Map(schoolDirectory(directory).map(school=>[school.key,school])),others=people.filter(person=>!isSchoolContact(person));
  const count=document.getElementById('contactMatchCount');
  const total = others.length + schools.reduce((sum,school)=>sum+school.contacts.length,0);
  if(count)count.textContent=total+(total===1?' contact':' contacts')+(schools.length?' · '+schools.length+' school'+(schools.length===1?'':'s'):'');
  panel.innerHTML=schools.map(match=>{
    const school=fullSchools.get(match.key) || match,names=school.contacts.map(person=>person.name).filter(Boolean),preview=names.slice(0,2).join(' · ')+(names.length>2?' +'+(names.length-2)+' more':'');
    return '<button class="contact-directory-card contact-school-card" type="button" data-open-school-key="'+escapeAttribute(school.key)+'" aria-haspopup="dialog" aria-label="View contacts for '+escapeAttribute(school.name)+'"><span class="contact-card-kind">School · '+school.contacts.length+' contact'+(school.contacts.length===1?'':'s')+'</span><strong>'+escapeHtml(school.name)+'</strong>'+(preview?'<span class="contact-card-preview">'+escapeHtml(preview)+'</span>':'')+'<span class="contact-card-open" aria-hidden="true">›</span></button>';
  }).join('')+others.map(person=>'<button class="contact-directory-card" type="button" data-open-person-key="'+escapeAttribute(peopleContactKey(person))+'" aria-haspopup="dialog" aria-label="View '+escapeAttribute(peopleContactDisplayName(person))+'"><strong>'+escapeHtml(peopleContactDisplayName(person))+'</strong><span class="contact-card-preview">'+escapeHtml([person.role,normalizeOperatorKey(person.organization)!==normalizeOperatorKey(peopleContactDisplayName(person))?person.organization:''].filter(Boolean).join(' · '))+'</span>'+(person.email || person.phone?'<span class="contact-card-communication">'+escapeHtml(person.email || person.phone)+'</span>':'')+'<span class="contact-card-open" aria-hidden="true">›</span></button>').join('') || '<p>No matching people. Add a contact to save their details.</p>';
  const deleted=peopleContacts.filter(person=>person.archivedAt);
  if(deleted.length)panel.insertAdjacentHTML('beforeend','<details class="deleted-contacts"><summary>Deleted contacts ('+deleted.length+')</summary>'+deleted.map(person=>'<div><span>'+escapeHtml(peopleContactDisplayName(person))+' · '+escapeHtml(person.organization)+'</span><button type="button" class="edit-card" data-restore-person="'+escapeAttribute(person.id)+'">Restore</button></div>').join('')+'</details>');
  panel.querySelectorAll('[data-open-school-key]').forEach(button=>button.onclick=()=>openPeopleContactView(button.dataset.openSchoolKey,true));
  panel.querySelectorAll('[data-open-person-key]').forEach(button=>button.onclick=()=>openPeopleContactView(button.dataset.openPersonKey));
  panel.querySelectorAll('[data-restore-person]').forEach(button=>button.onclick=()=>restorePeopleContact(button.dataset.restorePerson));
}

function restorePeopleContact(id) {
  try { commitPeopleContacts(peopleContacts.map(person=>person.id===id?{...person,archivedAt:'',updatedAt:new Date().toISOString()}:person)); return true; }
  catch (error) { alert('Could not restore this contact. It is still in Deleted contacts. Please retry.'); return false; }
}

function deletePeopleContact(key) {
  const person = getPeopleDirectory().find(item => peopleContactKey(item) === key);
  if (!person || !confirm('Delete ' + peopleContactDisplayName(person) + ' from the shared contact list and name suggestions? Existing leads and event records will keep their details. You can restore this contact under Deleted contacts.')) return;
  const existing = peopleContacts.find(item => peopleContactKey(item) === key);
  const deleted = normalizePeopleContact({...person, id:existing?.id || crypto.randomUUID(), archivedAt:new Date().toISOString(), updatedAt:new Date().toISOString()});
  try { commitPeopleContacts(existing ? peopleContacts.map(item => item.id === existing.id ? deleted : item) : [...peopleContacts,deleted]); return true; }
  catch (error) { alert('Could not remove this contact. It is still in the contact list. Please retry.'); return false; }
}
function renderContactExtraField(field = {}) {
  return `<div class="contact-extra-field"><label><span>Detail name</span><input data-extra-label value="${escapeAttribute(String(field.label || ''))}" maxlength="160" placeholder="Column name" /></label><label><span>Value</span><textarea data-extra-value rows="2" maxlength="10000">${escapeHtml(String(field.value == null ? '' : field.value))}</textarea></label><button type="button" class="contact-icon-action contact-delete" data-remove-extra aria-label="Remove detail" title="Remove detail">${icons.trash}</button></div>`;
}
const contactCategories = [
  ['Regional Managers','Regional manager','Vendor and territory'],
  ['Sales rep','Sales rep','Distributor and territory'],
  ['School','School contact','School or district'],
  ['Vendor','Vendor contact','Manufacturer or brand'],
  ['Distributor','Distributor contact','Buyer or category manager'],
  ['Admin Contact','Admin contact','Office or program support'],
  ['Our team','Our team','Pierce Cartwright staff'],
  ['Operator / Restaurant','Operator contact','Person at a restaurant or facility'],
  ['Other','Other contact','Any other role']
];
function contactEditorCategory(person) {
  if (['Regional Managers','Sales rep','School'].includes(person.category)) return person.category;
  if (isSchoolContact(person)) return 'School';
  if (contactMatchesFilter(person,'regional')) return 'Regional Managers';
  if (isSalesRepFor(person,'all')) return 'Sales rep';
  return person.category || 'Other';
}
function contactLayout(category) {
  const school = category === 'School';
  const labels = {name:'Name',organization:'Company / organization',role:'Job title',email:'Email',
    phone:'Phone',schoolName:'School name',location:'Location',address:'Address',website:'Website',
    groups:'Groups',notes:'Notes'};
  const primary = ['name','organization','role','location','email','phone'];
  if (school) {
    Object.assign(labels,{schoolName:'School or district name',organization:'Organization (optional)',name:'Contact name (optional)',role:'Role / department'});
    primary.splice(0,4,'schoolName','organization','name','role');
    primary.push('location','address');
  } else if (category === 'Regional Managers' || category === 'Sales rep') {
    labels.organization = category === 'Sales rep' ? 'Distributor' : 'Vendor / company';
    labels.location = 'Territory / region';
  } else if (category === 'Admin Contact') {
    labels.role = 'Role / responsibility';
    primary[3] = 'groups';
  } else if (category === 'Our team') {
    labels.role = 'Role / department';
    labels.location = 'Office / region';
  } else if (category === 'Vendor' || category === 'Distributor') {
    labels.organization = category === 'Vendor' ? 'Vendor / company' : 'Distributor';
    primary[3] = 'website';
  } else {
    if (category === 'Operator / Restaurant') labels.organization = 'Restaurant / facility';
    primary.push('address','website');
  }
  primary.push('notes');
  return {labels,primary,secondary:Object.keys(labels).filter(key=>!primary.includes(key))};
}

function openPeopleContactForm(person = {}) {
  const model = window.foodBrokerContactDirectory;
  const adding = !person.id && !person.name && !person.organization && !person.schoolName;
  person = {...person,...model.normalizeContact(person),...contactCommunicationFields(person)};
  const existing = adding ? null : peopleContacts.find(item=>peopleContactKey(item)===peopleContactKey(person));
  const original = adding ? '' : contactEditorCategory(person);
  const options = contactCategories.slice();
  if (!options.some(([value])=>value===person.category)) options.push([person.category,person.category]);
  const dialog = createVisitDialog(existing ? 'Edit shared contact' : 'Add shared contact');
  dialog.classList.add('contact-editor');
  dialog.setAttribute('aria-label',existing?'Edit shared contact':'Add shared contact');
  const body = dialog.querySelector('[data-visit-entry-body]');
  const defaults = {usfoods:'US Foods',sysco:'Sysco',pc:'Pierce Cartwright'};
  if (adding && activeContactFilter.startsWith('group:')) person.groups = [activeContactFilter.slice(6)];
  if (original==='School' && !person.schoolName) person.schoolName = model.schoolName(person);
  const fields = Object.entries(contactLayout(original).labels).map(([key,label])=>{
    const value = key==='groups' ? person.groups.join(', ') : person[key] || '';
    const type = key==='email'?'email':key==='phone'?'tel':'text';
    const control = key==='notes' ? '<textarea name="notes" rows="3" maxlength="10000">'+escapeHtml(value)+'</textarea>' :
      '<input name="'+key+'" type="'+type+'" value="'+escapeAttribute(value)+'"'+(key==='groups'?' placeholder="Separate groups with commas"':'')+'>';
    return '<label data-field="'+key+'"><span>'+label+'</span>'+control+'</label>';
  }).join('');
  body.innerHTML = '<section class="contact-chooser" hidden><h3>Choose a category</h3><p>Contacts are shared with your team.</p>' +
    '<div class="contact-options">'+contactCategories.map(([value,label,hint])=>
      '<button type="button" data-contact-category="'+escapeAttribute(value)+'"><strong>'+escapeHtml(label)+'</strong><span>'+escapeHtml(hint)+'</span></button>'
    ).join('')+'</div></section>' +
    '<form hidden><div class="contact-category-row"><label><span>Contact category</span><select name="category">'+
    options.map(([value,label])=>'<option value="'+escapeAttribute(value)+'">'+escapeHtml(label)+'</option>').join('')+
    '</select></label><p data-category-help></p></div>' +
    '<div class="contact-fields" data-main-fields>'+fields+'</div>' +
    '<details class="contact-extra-editor"><summary>Additional details'+(person.extraFields.length?' ('+person.extraFields.length+')':'')+'</summary>' +
    '<div class="contact-fields" data-secondary-fields></div><div data-contact-extra-fields>'+person.extraFields.map(renderContactExtraField).join('')+'</div>' +
    '<button type="button" data-add-extra class="ghost-action">+ Add detail</button></details>' +
    '<p role="alert" data-contact-error></p><div class="form-actions"><button class="primary-action" type="submit">Save contact</button></div></form>';
  const form = body.querySelector('form'), chooser = body.querySelector('.contact-chooser');
  const labels = new Map([...form.querySelectorAll('[data-field]')].map(label=>[label.dataset.field,label]));
  const {category,role,organization,schoolName} = form.elements;
  const automatic = new Map();
  if ((original==='Sales rep' && /^sales rep(?:resentative)?$/i.test(role.value)) ||
      (original==='Regional Managers' && /^regional manager$/i.test(role.value))) automatic.set(role,role.value);
  for (const control of [role,organization]) control.addEventListener('input',()=>automatic.delete(control));
  function suggest(input,value) {
    if (!input.value || input.value===automatic.get(input)) {
      input.value = value;
      automatic.set(input,value);
    }
  }
  function selectCategory(value) {
    chooser.hidden = true;
    form.hidden = false;
    category.value = value;
    const layout = contactLayout(value), school = value==='School';
    // Move the same controls, keeping unsaved values and autocomplete bindings.
    for (const [key,label] of labels) label.querySelector('span').textContent = layout.labels[key];
    form.querySelector('[data-main-fields]').append(...layout.primary.map(key=>labels.get(key)));
    form.querySelector('[data-secondary-fields]').append(...layout.secondary.map(key=>labels.get(key)));
    form.elements.namedItem('name').required = organization.required = !school;
    schoolName.required = school;
    organization.placeholder = school?'District or parent organization':'Choose or type a company';
    form.querySelector('[data-category-help]').textContent = school ?
      'Use the same school name to group people together.' : 'Shared with your team.';
    if (adding || value!==original || automatic.size) {
      suggest(role, value===original ? person.role : value==='Regional Managers'?'Regional Manager':value==='Sales rep'?'Sales rep':'');
      if (adding) suggest(organization, value==='Our team'?'Pierce Cartwright':school?'':defaults[activeContactFilter] || '');
    }
    form.querySelector('[data-contact-error]').textContent = '';
  }
  attachContactValueSuggestions(form);
  chooser.hidden = !adding;
  if (adding) chooser.querySelector('button').autofocus = true;
  if (!adding) selectCategory(original);
  chooser.querySelectorAll('button').forEach(button=>button.onclick=()=>{
    selectCategory(button.dataset.contactCategory);
    form.querySelector('[data-main-fields] input').focus();
  });
  category.onchange = () => selectCategory(category.value);
  body.querySelector('[data-add-extra]').onclick=()=>body.querySelector('[data-contact-extra-fields]').insertAdjacentHTML('beforeend',renderContactExtraField());
  body.querySelector('[data-contact-extra-fields]').addEventListener('click',event=>{const button=event.target.closest('[data-remove-extra]');if(button)button.closest('.contact-extra-field').remove();});
  body.querySelector('form').onsubmit = event => {
    event.preventDefault();
    body.querySelector('[data-contact-error]').textContent = '';
    const values = Object.fromEntries(new FormData(event.currentTarget));
    if (values.category==='School') {
      values.schoolName = values.schoolName.trim();
      if (!values.schoolName) {body.querySelector('[data-contact-error]').textContent='Enter a school or district name.';return;}
      if (!values.organization.trim() && (!existing || existing.organization)) values.organization = values.schoolName;
    } else if (!values.organization.trim() || !values.name.trim()) {
      body.querySelector('[data-contact-error]').textContent='Enter the name and organization.';return;
    }
    // Preserve imported categories when they still give the selected layout.
    // A custom title may no longer identify the person as a rep or manager.
    const groups = values.groups.split(',').map(value=>value.trim()).filter(Boolean);
    if (values.category===original && contactEditorCategory({...values,groups,category:person.category})===original) {
      values.category = person.category;
    }
    const extraFields=[...body.querySelectorAll('.contact-extra-field')].map(row=>({label:row.querySelector('[data-extra-label]').value.trim(),value:row.querySelector('[data-extra-value]').value})).filter(field=>field.label || field.value);
    if(extraFields.some(field=>!field.label)){body.querySelector('[data-contact-error]').textContent='Give each additional detail a name.';return;}
    const next = normalizePeopleContact({ ...person, ...existing, ...values, id:existing?.id || crypto.randomUUID(),
      groups, extraFields, name: values.name.trim(), organization: values.organization.trim(), updatedAt: new Date().toISOString(),
      previousNames: [...(existing?.previousNames || []), ...(person.name && person.name !== values.name.trim() ? [person.name] : [])] });
    const duplicate = peopleContacts.find(item => item.id !== existing?.id && peopleContactKey(item) === peopleContactKey(next));
    if (duplicate) { body.querySelector('[data-contact-error]').textContent = 'This person is already saved for that organization.'; return; }
    try { commitPeopleContacts(existing ? peopleContacts.map(item => item.id === existing.id ? next : item) : [...peopleContacts,next]); }
    catch (error) { body.querySelector('[data-contact-error]').textContent = 'Could not save this contact. Your entries are still in this form. Please retry before closing.'; return; }
    applyContactNameCorrections(); renderPeopleContacts(); dialog.close();
  };
  dialog.showModal();
}

function attachPeopleSuggestions(input, onPick, field = () => ({repGroup:input.dataset.repGroup})) {
  if (!input || input.dataset.peopleBound) return;
  input.dataset.peopleBound = 'true';
  const datalist = document.createElement('datalist'); datalist.id = `people-${crypto.randomUUID()}`;
  input.after(datalist);
  bindSuggestionList(input, datalist.id);
  const directory = () => getPeopleDirectory(field());
  const refresh = () => {
    const lastComma = input.value.lastIndexOf(',');
    const terms = normalizeOperatorKey(input.value.slice(lastComma + 1)).split(' ');
    const prefix = lastComma < 0 ? '' : input.value.slice(0, lastComma + 1) + ' ';
    const selected = new Set(normalizeStringList(prefix).map(normalizeOperatorKey));
    const names = new Map();
    directory().forEach(person => {
      const key = normalizeOperatorKey(person.name);
      if (key && !selected.has(key) && !names.has(key) && terms.every(term => key.includes(term))) names.set(key, person);
    });
    datalist.innerHTML = [...names.values()].map(person => `<option value="${escapeAttribute(prefix + person.name)}" label="${escapeAttribute([person.organization,person.role].filter(Boolean).join(' · '))}"></option>`).join('');
  };
  input.addEventListener('input',refresh); input.addEventListener('focus',refresh);
  input.addEventListener('change', () => {
    input.value = correctPeteName(input.value);
    if (!onPick) return;
    const match = directory().find(person => normalizeOperatorKey(person.name) === normalizeOperatorKey(input.value));
    if (match) onPick(match);
  });
}

function correctContactNames(value, aliases = []) {
  if (typeof value === 'string') {
    if (value.startsWith('data:')) return value;
    let result = correctPeteName(value);
    aliases.forEach(([from,to]) => { if (result === from) result = to; });
    return result;
  }
  if (Array.isArray(value)) return value.map(item => correctContactNames(item,aliases));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key,item]) => {
    // Renaming a contact must leave editor attribution intact. Rewriting history
    // on each refresh would queue another save even when no sample fields changed.
    if (key === 'previousNames' || key === '_activity' || key === '_audit' || key === '_createdAudit') return [key,item];
    return [key,correctContactNames(item,aliases)];
  }));
  return value;
}
function applyContactNameCorrections() {
  const aliases = peopleContacts.flatMap(person => person.previousNames.map(name => [name,person.name]));
  cloudSectionConfigs.filter(section => section.key !== peopleContactsStorageKey).forEach(section => {
    const before = section.get(); const after = correctContactNames(before,aliases);
    if (JSON.stringify(before) === JSON.stringify(after)) return;
    section.set(after);
    const local = getLocalCloudCacheConfig(section.localKey || section.key) || section;
    writeLocalSection(local.key, local.get()); scheduleCloudSave(section.key);
  });
}

let peteCorrectionUser = '';
async function correctPeteTeamRecords() {
  const user = getCloudUser(); const client = getCloudClient();
  if (!user || !client || !window.foodBrokerBaseAuth?.isSuperUser() || peteCorrectionUser === user.id) return;
  for (const table of ['app_records','team_app_records']) {
    let offset = 0;
    while (true) {
      const {data,error} = await client.from(table).select('id,data,updated_at,record_key').eq('record_type',table==='app_records'?cloudRecordType:teamCloudRecordType).order('id').range(offset,offset+99);
      if (error) throw error;
      for (const row of data || []) {
        // Directory corrections use the normal version-checked save path.
        if (table === 'team_app_records' && ['broker-whiteboard-people-contacts','broker-whiteboard-address-book'].includes(row.record_key)) continue;
        const corrected = correctContactNames(row.data);
        if (JSON.stringify(corrected) === JSON.stringify(row.data)) continue;
        const saved = await client.from(table).update({data:{...corrected,syncProtocol:3,syncWriteBase:row.updated_at}}).eq('id',row.id).eq('updated_at',row.updated_at).select('id');
        if (saved.error || !saved.data?.length) throw saved.error || new Error('A record changed during name correction; retry on next sync.');
      }
      if ((data || []).length < 100) break;
      offset += 100;
    }
  }
  peteCorrectionUser = user.id;
}

function setContactsView(view) {
  const contacts = view === 'contacts';
  document.getElementById('operatorsView').hidden = contacts;
  document.getElementById('otherContactsView').hidden = !contacts;
  document.getElementById('showOperatorsView').setAttribute('aria-pressed', String(!contacts));
  document.getElementById('showOtherContactsView').setAttribute('aria-pressed', String(contacts));
  if (contacts) renderPeopleContacts();
}
window.addEventListener('DOMContentLoaded', () => {
  document.getElementById('showOperatorsView').onclick = () => setContactsView('operators');
  document.getElementById('showOtherContactsView').onclick = () => setContactsView('contacts');
  document.querySelector('#addPeopleContact')?.addEventListener('click',()=>{ setContactsView('contacts'); openPeopleContactForm(); });
  document.querySelector('.contact-filter-buttons')?.addEventListener('click',event=>{const button=event.target.closest('[data-contact-filter]');if(button){activeContactFilter=button.dataset.contactFilter;renderPeopleContacts();}});
  document.querySelector('#peopleContactSearch')?.addEventListener('input',renderPeopleContacts);
  document.querySelectorAll('input[data-rep-group]').forEach(input => attachPeopleSuggestions(input));
  attachPeopleSuggestions(elements.marketVisitorName, null, () => ({
    contactRole:'regional', vendor:elements.marketVisitType.value === 'manufacturer' ? elements.marketVisitVendor.value : ''
  }));
  applyContactNameCorrections(); renderPeopleContacts();
});
