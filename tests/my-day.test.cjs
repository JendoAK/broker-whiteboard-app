const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {dayItems,plusDays,feedbackId,displayTime,followUpChanges} = require('../my-day.js');
const {sharedRecipient,reminderFields} = require('../sample-follow-ups.js');
const {merge} = require('../cloud-work-sync.js');
const {today} = require('../task-date-parser.js');
const day = '2026-12-07';
const yesterday = '2026-12-06';
const tomorrow = '2026-12-08';
const agenda = data => dayItems({day,leads:[],tasks:[],visits:[],orders:[],selectedVisits:new Map(),...data});
const ids = items => items.map(i=>i.id);

test('My Day includes only active leads due today or earlier, with overdue items first',()=>{
  const leads = [{id:'late',due:yesterday},{id:'today',due:day},{id:'soon',due:tomorrow},
    {id:'done',due:yesterday,status:'Done'},{id:'archive',due:day,archivedAt:day},{id:'deleted',due:yesterday,deletedAt:day},
    {id:'invalid',due:'2026-02-31'},{id:'legacy',due:'2025-13-04'},{id:'none'}];
  const items = agenda({leads});
  assert.deepEqual(ids(items),['late','today']);
  assert.deepEqual(items.map(i=>i.overdue),[true,false]);
});

test('Pinned, high priority and due to-dos appear once, without changing their dates',()=>{
  const tasks = [{id:'late',due:yesterday,myDay:day,priority:'High'}, {id:'pinned',myDay:day,due:tomorrow},
    {id:'high',priority:'High'}, {id:'due',due:day}, {id:'old',myDay:yesterday},
    {id:'done',status:'Done',priority:'High'}, {id:'archived',myDay:day,archivedAt:day}];
  const before = structuredClone(tasks);
  const items = agenda({tasks});
  assert.deepEqual(ids(items),['late','due','pinned','high']);
  assert.deepEqual(tasks,before);
  assert.equal(items.filter(item=>item.overdue).length,1);
});

test('Finishing a lead follow-up keeps the pipeline stage, sample links and notes',()=>{
  const lead = {id:'l',account:'Cafe',status:'Follow Up',due:yesterday,note:'Call back',sampleIds:['s']};
  const [item] = agenda({leads:[lead]});
  const done = followUpChanges(item,lead,day);
  assert.deepEqual(done,{due:''});
  assert.deepEqual(agenda({leads:[{...lead,...done}]}),[]);
  assert.deepEqual(followUpChanges(item,lead,day,{date:tomorrow}),{due:tomorrow});
  assert.equal(lead.due,yesterday);
});

test('Completing a to-do records its completion, including sample feedback',()=>{
  const task = {id:feedbackId('s'),status:'In Progress',due:day,dueTime:'15:00',notes:'Keep'};
  const [item] = agenda({tasks:[task]});
  const changes = followUpChanges(item,task,day);
  assert.equal(changes.status,'Done');
  assert.ok(Number.isFinite(Date.parse(changes.completedAt)));
  assert.deepEqual(agenda({tasks:[{...task,...changes}],leads:[{id:'l',sampleIds:['s']}],
    orders:[{id:'s',status:'Delivered'}]}),[]);
});

test('Moving a pinned or important task respects its new date and time and preserves priority',()=>{
  for (const props of [{myDay:day},{priority:'High'},{priority:'High',myDay:day},{}]) {
    const task = {id:'move',due:yesterday,dueTime:'08:15',...props};
    const [item] = agenda({tasks:[task]});
    const moved = {...task,...followUpChanges(item,task,day,{date:tomorrow,time:'13:45'})};
    assert.equal(moved.priority,task.priority);
    assert.equal(moved.dueTime,'13:45');
    assert.equal(moved.due,tomorrow);
    assert.deepEqual(agenda({tasks:[moved]}),[]);
    assert.deepEqual(ids(agenda({day:tomorrow,tasks:[moved]})),['move']);
    assert.equal(agenda({day:plusDays(day,2),tasks:[moved]})[0].overdue,true);
  }
  assert.deepEqual(ids(agenda({tasks:[{id:'priority',priority:'High',due:tomorrow}]})),['priority']);
});

test('Actions skip changed schedules, closed or missing records and shared tracking items',()=>{
  const task = {id:'t',due:day,dueTime:'11:00'};
  const [item] = agenda({tasks:[task]});
  for (const update of [{id:'other'},{due:tomorrow},{dueTime:'12:00'},{status:'Done'},{deletedAt:day},{archivedAt:day}]) {
    assert.equal(followUpChanges(item,{...task,...update},day,{date:tomorrow}),null);
  }
  assert.equal(followUpChanges(item,undefined,day),null);
  for (const type of ['visit','call','sample']) assert.equal(followUpChanges({...item,type},task,day),null);
});

test('Schedules combine personal appointments and selected visits in chronological order',()=>{
  const visits = [
    {id:'team',type:'manufacturer',startDate:yesterday,endDate:tomorrow,calls:[
      {id:'pm',date:day,startTime:'2:00 PM'}, {id:'am',date:day,startTime:'9:30 AM'},
      {id:'later',date:tomorrow}, {id:'canceled',date:day,status:'Cancelled'}]},
    {id:'selected',startDate:day,type:'manufacturer'},
    {id:'other',startDate:day,type:'manufacturer'},
    {id:'archived',archivedAt:day,calls:[{id:'hidden',date:day}]},
    {id:'personal',startDate:day,type:'personal',startTime:'10:00'},
    {id:'show',startDate:yesterday,endDate:day,type:'foodshow',startTime:'12:00 PM'}];
  const items = agenda({visits,selectedVisits:new Map([['selected','Short title'],['team','Already has calls']])});
  assert.deepEqual(ids(items),['am','personal','show','pm','selected']);
  assert.equal(items.at(-1).title,'Short title');
  assert.equal(items[0].visitId,'team');
  assert.equal(items[0].group,'schedule');
});

test('Times from tasks and appointments use the same twelve-hour display',()=>{
  assert.deepEqual(['00:00','09:30','12:00','15:05','2:30 pm','12:20 AM','25:99',''].map(displayTime),
    ['12:00 AM','9:30 AM','12:00 PM','3:05 PM','2:30 PM','12:20 AM','','']);
});

test('Only outstanding arrivals are due, including legacy DOT orders',()=>{
  const orders = [{id:'dot:1',_dotId:'1',expected:yesterday,status:'Ordered'}, {id:'1',expected:day,status:'In Transit'},
    {id:'2',expected:tomorrow}, {id:'3',expected:day,status:'Received'}, {id:'4',expected:yesterday,status:'Cancelled'},
    {id:'5',expected:day,archivedAt:day}, {id:'6',expected:yesterday,deletedAt:day}, {id:'7',status:'Delivered',expected:day}];
  const items = agenda({orders});
  assert.deepEqual(ids(items),['dot:1','1']);
  assert.match(items[0].detail,/DOT/);
  assert.equal(items[0].overdue,true);
  assert.notEqual(feedbackId('dot:1'),feedbackId('1'));
});

test('A teammate delivery can prompt the lead owner after the sample is archived',()=>{
  const leads = [{id:'lead',account:'Cafe',sampleIds:['a','b','c','d','e']},
    {id:'former',archivedAt:day,sampleIds:['old']}];
  const orders = ['a','b','c','d','e','old','unlinked'].map(id=>({id,archivedAt:day,
    status:id==='a'?'Delivered':'Delivered / Shown',deletedAt:id==='e'?day:''}));
  const tasks = [{id:feedbackId('b'),due:tomorrow},{id:feedbackId('c'),status:'Done'},{id:feedbackId('d'),archivedAt:day}];
  const items = agenda({leads,orders,tasks});
  assert.deepEqual(ids(items),['a']);
  assert.equal(items[0].type,'feedback');
  assert.equal(items[0].title,'Cafe');
  tasks.push({id:feedbackId('a'),due:day});
  assert.deepEqual(ids(agenda({leads,orders,tasks})),[feedbackId('a')]);
});

test('Alaska calendar days stay correct across midnight, daylight saving, leap day and New Year',()=>{
  assert.equal(today(new Date('2026-12-08T08:59:59Z')),day);
  assert.equal(today(new Date('2026-12-08T09:00:00Z')),tomorrow);
  assert.equal(plusDays('2026-03-06',3),'2026-03-09');
  assert.equal(plusDays('2026-10-29',7),'2026-11-05');
  assert.equal(plusDays('2028-02-26',3),'2028-02-29');
  assert.equal(plusDays('2026-12-28',14),'2027-01-11');
});

test('Sharing the account is opt-in and picks the rep for the lead distributor',()=>{
  const lead = {id:'private',account:'Cafe',salesRep:'USF rep',syscoSalesRep:'Sysco rep',
    distributor:'US Foods',note:'Confidential',attachments:[{name:'private file'}]};
  assert.equal(sharedRecipient(lead),'');
  assert.equal(sharedRecipient(lead,false),'');
  assert.equal(sharedRecipient(lead,true),'Cafe · USF rep');
  assert.equal(sharedRecipient({...lead,distributor:'Sysco'},true),'Cafe · Sysco rep');
  assert.equal(sharedRecipient({...lead,distributor:'Other'},true),'Cafe');
  const task = reminderFields(feedbackId('s'),{product:'Pasta',vendor:'Kitchen'},lead,tomorrow);
  assert.equal(task.notes,'Cafe · USF rep');
  assert.equal(task.due,tomorrow);
  assert.equal(task.vendor,'Kitchen');
  assert.doesNotMatch(JSON.stringify(task),/Confidential|private|Sysco/);
});

test('Concurrent requests keep both sample links and concurrent reminders merge by order ID',()=>{
  const base = [{id:'l',account:'Cafe'}];
  const local = [{...base[0],sampleIds:['a']}];
  const remote = [{...base[0],sampleIds:['b'],account:'Cafe North'}];
  const [lead] = merge(base,local,remote);
  assert.deepEqual(lead.sampleIds.sort(),['a','b']);
  assert.equal(lead.account,'Cafe North');
  const a = reminderFields(feedbackId('a'),{product:'Tea'},lead,day);
  const b = {...a,due:tomorrow};
  assert.deepEqual(merge([], [a], [b]),[a]);
});

test('The app and offline cache use matching versions of the daily view and follow-up scripts',()=>{
  const read = file => fs.readFileSync(path.resolve(__dirname,'..',file),'utf8');
  const html = read('index.html');
  const worker = read('service-worker.js').split('self.addEventListener')[0];
  const shell = vm.runInNewContext(worker+'\nAPP_SHELL;');
  for (const asset of ['my-day.css','my-day.js','sample-follow-ups.js','app.js']) {
    const urls = shell.filter(url=>url.startsWith('./'+asset+'?'));
    assert.equal(urls.length,1,asset);
    assert.ok(html.includes('"'+urls[0].slice(2)+'"'),asset);
  }
  assert.ok(html.indexOf('data-main-src="my-day.js') < html.indexOf('data-main-src="sample-follow-ups.js'));
});
