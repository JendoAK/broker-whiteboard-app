const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const source = file => fs.readFileSync(path.join(__dirname, "..", file), "utf8");

function fn(file, name) {
  const match = source(file).match(new RegExp("^function " + name + "\\([^]*?^}", "m"));
  assert.ok(match, name);
  return match[0];
}
const target = { id: "account-a", name: "Local’s" };
const operator = (patch = {}) => ({ operatorId: target.id, operatorName: "Local's", productIds: [], productNotes: {}, ...patch });
const visit = (id, date, patch = {}) => ({ id, name: id, status: "Completed", type: "personal", startDate: date, endDate: date,
  operatorLinks: [operator()], calls: [], notes: "", productIds: [], newProductIds: [], ...patch });
const now = new Date(2026, 11, 11, 12, 30);
function fixture() {
  const c = { module: { exports: {} }, window: { foodBrokerDay: { model: require("../my-day.js") } },
    addressBook: [{id: target.id, operation: target.name}], marketVisits: [], cards: [], samples: [], dotOrders: [],
    stockProducts: [], eventProducts: [], getMarketVisitProducts: visit => visit.lineup || [] };
  vm.createContext(c);
  for (const name of ["normalizeOperatorKey","getMarketVisitDisplayName","marketProductAliases","getMarketProductNote","parseLocalDate","toDateKey","getUnifiedSampleOrders"]) {
    vm.runInContext(fn("app.js", name), c);
  }
  vm.runInContext(fn("market-call-editor.js", "marketCallTimeInput") + "\n" + fn("market-events.js", "isMarketEvent"), c);
  vm.runInContext(source("last-visit.js"), c);
  return { c, read: (account=target, context={}) => c.module.exports.lookup(account, context, now) };
}

test("history uses encounter dates, includes archived visits and excludes the current visit, future, canceled and unvisited plans", () => {
  const {c,read} = fixture();
  c.marketVisits = [
    visit("current","2026-12-10",{notes:"current note"}),
    visit("future","2026-12-12"),
    visit("canceled","2026-12-09",{status:"Canceled",notes:"canceled note"}),
    visit("planned","2026-12-09",{status:"Planned",operatorLinks:[operator({productIds:["x"]})]}),
    visit("canceled-call","2026-12-09",{operatorLinks:[operator({notes:"canceled call note"})],calls:[operator({id:"canceled",kind:"call",status:"Cancelled",date:"2026-12-09"})]}),
    visit("invalid","2026-11-31",{notes:"bad imported date"}),
    visit("archived","2026-12-08",{notes:"Asked about muffins",archivedAt:"2026-12-09",updatedAt:"2026-12-01"}),
    visit("older","2026-11-10",{updatedAt:"2026-12-11"})
  ];
  const last=read(target,{visitId:"current",date:"2026-12-10"}).last;
  assert.equal(last.title,"archived");assert.deepEqual(Array.from(last.notes),["Asked about muffins"]);
  assert.equal(read(target,{visitId:"archived",date:"2026-11-08"}).last,null);
});

test("a timed call uses the previous actual call, ignores other operators and appointments, and updates when the time changes",()=>{
  const {c,read}=fixture();
  const call=(id,time,note,extra={})=>operator({id,kind:"call",date:"2026-12-11",startTime:time,notes:note,status:"Completed",...extra});
  c.marketVisits=[visit("vendor week","2026-12-07",{endDate:"2026-12-13",status:"In Progress",notes:"General team itinerary",
    operatorLinks:[operator(),operator({operatorId:"other",operatorName:"Other Kitchen",notes:"Private to this account"})],
    calls:[call("a","8:00 AM","Morning feedback"),call("b","10:00 AM","Second conversation"),call("c","4:00 PM","Afternoon plan"),
      call("d","11:00 AM","Travel", {kind:"appointment"}),call("e","11:00 AM","Other account",{operatorId:"other",operatorName:"Other Kitchen"})]})];
  assert.deepEqual(Array.from(read(target,{date:"2026-12-11",time:"09:00"}).last.notes),["Morning feedback"]);
  assert.deepEqual(Array.from(read().last.notes),["Second conversation"]);
  assert.equal(read(target,{visitId:"vendor week"}).last,null);
});

test("products and feedback belong to the selected operator, including product aliases, new products and removed items",()=>{
  const {c,read}=fixture();
  c.marketVisits=[visit("Tasting","2026-12-08",{notes:"Other accounts also visited",
    lineup:[{id:"sys",aliasProductIds:["usf","sys"],description:"Blueberry muffin",packaging:"6/12 oz"},
      {id:"new",description:"New tart"},{id:"other",description:"Someone else's item"}],
    operatorLinks:[operator({productIds:["usf","sys","new","removed"],notes:"Liked the muffin",productNotes:{usf:{note:"Send a case"},removed:{note:"Seasonal item"}}}),
      operator({operatorId:"b",operatorName:"Bakery",productIds:["other"],notes:"Other note"})]})];
  const last=read().last;assert.deepEqual(Array.from(last.notes),["Liked the muffin"]);
  assert.deepEqual(Array.from(last.products,p=>[p.name,p.feedback]),[["Blueberry muffin","Send a case"],["New tart",""],["Product no longer in catalog","Seasonal item"]]);
});

test("recorded feedback on an older personal visit and named foodshow conversations work without a completed status",()=>{
  const {c,read}=fixture();
  c.marketVisits=[visit("Personal visit","2026-12-02",{status:"Planned",operatorLinks:[operator({operatorId:"",operatorName:" LOCAL'S ",notes:"Liked soup"})]})];
  assert.equal(read().last.title,"Personal visit");
  c.marketVisits=[...c.marketVisits,visit("Foodshow","2026-12-03",{type:"foodshow",status:"In Progress",operatorLinks:[],notes:"Team-only logistics",
    conversations:[{operatorId:"account-a",organization:"Distributor hosting the rep",notes:"Met the chef",followUp:"Ask about a trial",interests:[{id:"x",description:"Frozen tart"}]},
      {operatorId:"another-id",organization:"Local's",notes:"Other table",interests:[]} ]})];
  assert.deepEqual(Array.from(read().last.notes),["Met the chef","Ask about a trial"]);
  assert.deepEqual(Array.from(read().last.products,p=>p.name),["Frozen tart"]);
});

test("exact names, IDs, account numbers and renames keep similarly named locations apart",()=>{
  const {c,read}=fixture();
  c.addressBook=[{id:"a",operation:"Market Cafe",accountNumber:"11"},{id:"b",operation:"Market Cafe",accountNumber:"22"}];
  c.marketVisits=[visit("A visit","2026-12-01",{operatorLinks:[operator({operatorId:"a",operatorName:"Old Market Cafe",notes:"A only"})]}),
    visit("B visit","2026-12-08",{operatorLinks:[operator({operatorId:"b",operatorName:"Market Cafe",notes:"B only"})]}),
    visit("Unknown location","2026-12-09",{operatorLinks:[operator({operatorId:"",operatorName:"Market Cafe",notes:"No ID"})]})];
  assert.equal(read({name:"Market Cafe"}).ambiguous,true);
  assert.equal(read({name:"Market Cafe",accountNumber:"11"}).last.title,"A visit");
  assert.equal(read({name:"Market Cafe",id:"b"}).last.title,"B visit");
  assert.equal(read({name:"Market Cafe Downtown"}).last,null);
  c.cards=[{account:"Market Cafe",accountNumber:"11",sampleIds:["one"]},{account:"Market Cafe",accountNumber:"22",sampleIds:["two"]}];
  c.samples=["one","two"].map(id=>({id,product:id,status:"Requested"}));
  assert.deepEqual(Array.from(read({name:"Market Cafe",id:"a"}).orders,p=>p.id),["one"]);
});

test("outstanding samples include standard, DOT and personal lead links even without a past visit",()=>{
  const {c,read}=fixture();
  const sample=(id,requestedFor,status="Requested",patch={})=>({id,requestedFor,status,product:id,...patch});
  c.cards=[{account:"Local's",sampleIds:["mine","dot:dot","shared"]},{account:"Other",sampleIds:["other"]},
    {account:"Local's",deletedAt:"today",sampleIds:["deletedLead"]}];
  c.samples=[sample("mine",""),sample("shared","LOCAL'S · Alice","In Transit",{expected:"2026-12-12"}),sample("other",""),
    sample("archived","Local's","Requested",{archivedAt:"today"}),sample("prefix","Local's North · Alice"),sample("rep","Different · Local's"),
    sample("received","Local's","Received"),sample("delivered","Local's","Delivered"),sample("shown","Local's","Delivered / Shown"),
    sample("canceled","Local's","Cancelled"),sample("deletedLead","")];
  c.dotOrders=[sample("dot","","Added to PO",{expected:"2026-12-14"})];
  const result=read();assert.equal(result.last,null);
  assert.deepEqual(Array.from(result.orders,p=>p.id),["shared","dot:dot","mine","received"]);
  c.cards=[];assert.deepEqual(Array.from(read().orders,p=>p.id),["shared","received"]);
});

test("every changed app asset is registered with matching page and service worker versions",()=>{
  const shell=vm.runInNewContext(source("service-worker.js").split("self.addEventListener")[0]+"\nAPP_SHELL");
  const html=source("index.html");
  for(const file of ["last-visit.js","market-call-editor.js","market-visit-layout.js","foodshow-layout.js","visit-panels.css","app.js"]) {
    const urls=shell.filter(u=>u.startsWith("./"+file+"?v="));assert.equal(urls.length,1,file);
    assert.ok(html.includes('"'+urls[0].slice(2)+'"'),file);
  }
});
