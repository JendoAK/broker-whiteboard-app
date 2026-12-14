const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const markup = read('index.html');
function functions(file, names) {
  const source = read(file);
  return names.map(name => {
    const start = source.indexOf('function ' + name + '(');
    assert.notEqual(start, -1, name);
    return source.slice(start, source.indexOf('\n}', start) + 2);
  }).join('\n');
}
const source = [
  read('contact-directory-model.js'),
  read('vendor-directory.js'),
  functions('app.js', ['normalizeOperatorKey', 'normalizeStringList', 'bindSuggestionList', 'getInputSuggestionList', 'escapeHtml', 'escapeAttribute']),
  functions('market-events.js', ['normalizeEventAttendee']),
  functions('testkitchen-layout.js', ['kitchenPersonKey']),
  read('people-contacts.js')
].join('\n');

function setup() {
  const context = {
    window: {addEventListener() {}}, document: {createElement: () => ({})}, crypto,
    peopleContacts: [
      {name:'Daniel North', organization:'US Foods', role:'Sales rep'},
      {name:'Danielle Lee', organization:'USF', role:'Sales Representative'},
      {name:'Daniel South', organization:'Sysco', role:'Sales Rep'},
      {name:'Daniel West', organization:'Quality Sales', role:'Sales rep'},
      {name:'Daniel Manager', organization:'US Foods', role:'District Manager'},
      {name:'Daniel Buyer', organization:'', role:'Buyer'},
      {name:'Daniel Former', organization:'US Foods', role:'Sales rep', archivedAt:'2026-01-01'}
    ],
    addressBook: [{operation:'Example Cafe', primaryContact:{name:'Chris Daniels',role:'Head Chef'},
      usfSalesRep:'Chris Daniels, Jordan North', syscoSalesRep:'Jordan South'}],
    cards: [{salesRep:'Daniel South, Daniel Manager, Daniel Former, Daniel Buyer, Taylor North', syscoSalesRep:'Daniel North'}],
    marketVisits: [{attendees:[],calls:[],salesReps:['Daniel Unknown']}]
  };
  vm.runInNewContext(source, context);
  return context;
}

test('Contact categories put the relevant fields first and keep every field editable once', () => {
  const ctx = setup();
  for (const category of ['Sales rep','Regional Managers','School','Admin Contact','Vendor','Our team','Distributor','Operator / Restaurant','Other']) {
    const {labels,primary,secondary} = ctx.contactLayout(category);
    assert.deepEqual([...primary,...secondary].sort(),Object.keys(labels).sort());
    if (['Regional Managers','Sales rep'].includes(category)) {
      assert.ok(primary.includes('location') && primary.includes('organization'));
      assert.ok(secondary.includes('address') && secondary.includes('schoolName'));
    }
    if (category==='School') assert.equal(primary[0],'schoolName');
  }
});

test('Existing vendor and distributor contacts use their roles to select an editing layout', () => {
  const ctx = setup();
  assert.equal(ctx.contactEditorCategory({category:'Vendor',role:'Regional Sales Manager'}),'Regional Managers');
  assert.equal(ctx.contactEditorCategory({category:'Vendor',role:'National Sales Manager'}),'Vendor');
  assert.equal(ctx.contactEditorCategory({category:'Distributor',role:'Sales Representative'}),'Sales rep');
  assert.equal(ctx.contactEditorCategory({category:'Other',schoolName:'Neighborhood School'}),'School');
  assert.equal(ctx.contactEditorCategory({category:'Board members'}),'Board members');
});

test('The sales rep category accepts a custom job title and stays scoped to the selected company', () => {
  const ctx = setup();
  const rep = {category:'Sales rep',role:'Account executive',organization:'Sysco'};
  assert.equal(ctx.contactMatchesFilter(rep,'sales'),true);
  assert.equal(ctx.isSalesRepFor(rep,'sysco'),true);
  assert.equal(ctx.isSalesRepFor(rep,'usfoods'),false);
  assert.equal(ctx.contactMatchesFilter({...rep,category:'Distributor'},'sales'),false);
});

function field(context, id) {
  const tag = markup.match(new RegExp('<input id="' + id + '"[^>]*>'))[0];
  assert.doesNotMatch(tag, /\slist=/);
  const attrs = new Map(), handlers = {};
  const input = {
    value:'', dataset:{repGroup:tag.match(/data-rep-group="([^"]+)"/)[1]},
    setAttribute:(key, value) => attrs.set(key, value), removeAttribute:key => attrs.delete(key),
    after(list) { this.options = list; },
    addEventListener(type, fn) { handlers[type] = fn; }
  };
  context.attachPeopleSuggestions(input);
  assert.equal(attrs.has('list'), false, 'the browser must not open a second menu');
  assert.equal(attrs.get('autocomplete'), 'off');
  assert.equal(input.dataset.suggestionList, input.options.id);
  assert.equal(attrs.get('role'), 'combobox');
  return (text, event = 'input') => {
    input.value = text;
    handlers[event]();
    return [...input.options.innerHTML.matchAll(/<option value="([^"]*)"/g)].map(match => match[1]);
  };
}

test('lead and operator menus filter by company and sales role, even with bad historical assignments', () => {
  const ctx = setup();
  for (const id of ['salesRepInput','addressUsfSalesRep']) {
    const search = field(ctx, id);
    assert.deepEqual(search('', 'focus'), ['Daniel North','Danielle Lee','Jordan North','Taylor North']);
    assert.deepEqual(search('daniel'), ['Daniel North','Danielle Lee']);
    assert.deepEqual(search('South'), []);
  }
  for (const id of ['syscoSalesRepInput','addressSyscoSalesRep']) {
    const search = field(ctx, id);
    assert.deepEqual(search('Daniel'), ['Daniel South']);
    assert.deepEqual(search('Jordan'), ['Jordan South']);
    assert.deepEqual(search('North'), []);
  }
  assert.ok(ctx.getPeopleDirectory().some(p => p.name === 'Chris Daniels' && p.role === 'Head Chef'));
});

test('rep picks preserve earlier names, deduplicate and reflect contact edits on refocus', () => {
  const ctx = setup();
  const search = field(ctx, 'salesRepInput');
  ctx.peopleContacts.push({name:'DANIEL  NORTH', organization:'US Foods Anchorage', role:'Sales Rep'});
  assert.equal(search('Daniel North').length, 1);
  assert.deepEqual(search('Daniel North, Dani'), ['Daniel North, Danielle Lee']);
  ctx.peopleContacts[1].role = 'Category Manager';
  assert.deepEqual(search('Danielle', 'focus'), []);
});

test('rep-only fields in the tracker and market visits never promote mixed call attendees to reps', () => {
  const ctx = setup();
  ctx.marketVisits[0].calls.push({salesReps:['Daniel Guest','Chris Daniels']});
  for (const id of ['nestleSalesRep', 'marketSalesReps']) {
    const search = field(ctx, id);
    assert.deepEqual(search('Daniel'), ['Daniel North','Daniel South','Daniel Unknown','Daniel West','Danielle Lee']);
    assert.deepEqual(search('Chris'), []);
  }
  assert.ok(ctx.getPeopleDirectory().some(person => person.name === 'Daniel Guest'));
  const directory = ctx.getPeopleDirectory();
  const filtered = directory.filter(person=>ctx.contactMatchesFilter(person,'sales'));
  assert.deepEqual(Array.from(filtered,p=>p.name),Array.from(ctx.getPeopleDirectory({repGroup:'all'}),p=>p.name));
  assert.equal(ctx.contactEditorCategory(directory.find(p=>p.name==='Daniel Guest')),'Other');
  assert.ok(!filtered.some(p=>['Chris Daniels','Daniel Manager','Daniel Former'].includes(p.name)));
});

test('Regional managers take priority over call-level vendor contacts regardless of visit order', () => {
  const ctx = setup();
  const visits = [
    {attendees:[],vendor:'Acme',calls:[{salesReps:[],manufacturerContact:'A Manager'}],salesReps:[]},
    {attendees:[],vendor:'Acme',visitorName:'A Manager',salesReps:[],calls:[]}
  ];
  ctx.peopleContacts.push({name:'B Manager',category:'Vendor',organization:'Bakery',role:'National sales manager',groups:['Regional Managers']});
  for (const order of [visits,[...visits].reverse()]) {
    ctx.marketVisits=order;
    const managers=ctx.getPeopleDirectory().filter(p=>ctx.contactMatchesFilter(p,'regional'));
    assert.deepEqual(Array.from(managers,p=>p.name),['A Manager','B Manager']);
    assert.deepEqual(Array.from(ctx.getPeopleDirectory({contactRole:'regional'}),p=>p.name),['A Manager','B Manager']);
    assert.ok(managers.every(p=>ctx.contactEditorCategory(p)==='Regional Managers'));
    assert.equal(ctx.peopleContacts.at(-1).role,'National sales manager');
  }
});

test('A school-only record stays accessible alongside a same-person import, without combining other districts or shared inboxes',()=>{
  const ctx = setup();
  const contact={name:'Alex Lee',email:'office@example.org',category:'School',organization:'North District'};
  ctx.peopleContacts=[{...contact,id:'a'},{...contact,id:'b',organization:'',schoolName:'North District',category:'Other'},
    {...contact,id:'c',organization:'South District'},{...contact,id:'d',name:'Chris East'}];
  const directory=ctx.getPeopleDirectory().filter(p=>ctx.contactMatchesFilter(p,'school'));
  assert.equal(directory.length,4);
  const [north,south]=ctx.schoolDirectory(directory);
  assert.deepEqual(Array.from(north.contacts,p=>p.id),['a','d']);
  assert.deepEqual(Array.from(north.additional,p=>p.id),['b']);
  assert.deepEqual(Array.from(south.contacts,p=>p.id),['c']);
});

test('Historic role labels and category filters agree with the form',()=>{
  const ctx=setup();
  for(const [person,category,filter] of [
    [{category:'Regional Manager'},'Regional Managers','regional'],
    [{role:'Regional Sales Mgr.'},'Regional Managers','regional'],
    [{category:'Sales Representative'},'Sales rep','sales'],
    [{category:'Vendor',role:'Buyer'},'Vendor','category:Vendor'],
    [{category:'Operator / Restaurant'},'Operator / Restaurant','category:Operator / Restaurant'],
    [{category:'Distributor',role:'District Manager'},'Distributor','category:Distributor'],
    [{category:'Other'},'Other','category:Other']
  ]) {
    assert.equal(ctx.contactEditorCategory(person),category);
    assert.equal(ctx.contactMatchesFilter(person,filter),true);
  }
});

test('Empty operator contact slots never count as school contacts, but intentional school details stay visible',()=>{
  const ctx=setup();
  ctx.addressBook=[
    {operation:'West School',primaryContact:{name:'  '},secondaryContact:{email:'',phone:''}},
    {operation:'East School',primaryContact:{name:'Robin West'},secondaryContact:{}},
    {operation:'South School',primaryContact:{phone:'555-0123'},secondaryContact:{}}
  ];
  ctx.peopleContacts=[{id:'one',schoolName:'North Academy',category:'School'}];
  const schools=ctx.schoolDirectory(ctx.getPeopleDirectory());
  assert.deepEqual(Array.from(schools,s=>[s.name,s.contacts.length]),[['East School',1],['North Academy',1],['South School',1]]);
});

test('vendor and regional manager lookups honor company aliases and explicit contacts over history', () => {
  const ctx = setup();
  ctx.peopleContacts.push(
    {name:'A Manager',role:'Regional Sales Manager',organization:'Nestlé',category:'Vendor'},
    {name:'B Manager',role:'Regional Manager',organization:'Michael Foods',category:'Vendor'},
    {name:'C Buyer',role:'Buyer',organization:'Nestle',category:'Vendor'}
  );
  ctx.marketVisits[0].vendor = 'Nestle';
  ctx.marketVisits[0].visitorName = 'Chris Daniels';
  ctx.marketVisits[0].calls.push({salesReps:[],manufacturerContact:'Daniel South'});
  const names = (contactRole, vendor) => Array.from(ctx.getPeopleDirectory({contactRole, vendor}), p => p.name);
  assert.deepEqual(names('regional', 'Nestle'), ['A Manager']);
  assert.deepEqual(names('regional', 'Michael Foods'), ['B Manager']);
  assert.deepEqual(names('vendor', 'Nestle'), ['A Manager','C Buyer']);
  assert.deepEqual(names('vendor', ''), ['A Manager','B Manager','C Buyer']);
});

test('auto-filled and converted leads use only confirmed reps for the requested company', () => {
  const ctx = setup();
  const names = ['Daniel North','Daniel South','Chris Daniels','Daniel Manager','Daniel North','Unknown'];
  const fields = distributor => ({...ctx.leadRepsFromNames(names, distributor)});
  assert.deepEqual(fields('US Foods'), {salesRep:'Daniel North',syscoSalesRep:''});
  assert.deepEqual(fields('Sysco'), {salesRep:'',syscoSalesRep:'Daniel South'});
  assert.deepEqual(fields('Quality Sales'), {salesRep:'',syscoSalesRep:''});
  assert.equal(ctx.matchingSalesReps(ctx.addressBook[0].usfSalesRep, 'usfoods'), 'Jordan North');
});

test('a nested editor uses its own list before a shared list or a closing editor with the same ID', () => {
  const ctx = setup();
  const local = {id:'operatorChoices'}, behind = {id:'operatorChoices'}, shared = {id:'vendorSuggestions'};
  ctx.CSS = {escape: value => value};
  ctx.document.getElementById = id => id === shared.id ? shared : behind;
  const dialog = {querySelector: selector => selector === 'datalist#' + local.id ? local : null};
  const input = {dataset:{suggestionList:local.id},closest:() => dialog};
  assert.equal(ctx.getInputSuggestionList(input), local);
  input.dataset.suggestionList = shared.id;
  assert.equal(ctx.getInputSuggestionList(input), shared);
});
