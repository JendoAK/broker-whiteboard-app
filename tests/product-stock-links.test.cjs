const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.join(__dirname,'..'),app=fs.readFileSync(path.join(root,'app.js'),'utf8');
function part(source,name,indent=''){const start=source.indexOf('function '+name+'(');if(start<0)return '';const end=source.indexOf('\n'+indent+'function ',start+1);return source.slice(start,end<0?undefined:end);}
const clone=value=>JSON.parse(JSON.stringify(value));
const decode=value=>value.replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&');
function list(id){return {id,options:[],querySelectorAll(){return this.options;},set innerHTML(html){this.options=[...html.matchAll(/<option\s+([^>]+)>/g)].map(match=>{const attrs=Object.fromEntries([...match[1].matchAll(/([\w-]+)="([^"]*)"/g)].map(m=>[m[1],decode(m[2])]));return {value:attrs.value,label:attrs.label||'',textContent:'',dataset:{search:attrs['data-search']||''}};});}};}
function setup(){
 const stocks=[
  {id:'usf',distributor:'US Foods Anchorage',description:'Avocado halves',vendor:'Simplot',brandName:'Harvest Fresh',apn:'110001',manufacturerNumber:'MF100',packaging:'12/16 oz',storage:'Frozen',k12:true},
  {id:'sysco',distributor:'Sysco',description:'Avocado halves',vendor:'Simplot',supc:'770001',manufacturerNumber:'MF100',packaging:'12/16 oz',storage:'Frozen'},
  {id:'linford',distributor:'Linford',description:'Brioche buns',vendor:'Test Bakery',distributorNumber:'LF100',manufacturerNumber:'MF200',packaging:'6/12 count',storage:'Frozen'},
  {id:'quality',distributor:'Quality Sales',description:'Wheat rolls',vendor:'Test Bakery',distributorNumber:'QS100',manufacturerNumber:'MF300',packaging:'4/24 count',storage:'Frozen'}
 ];
 const lists=new Map(['productSearchSuggestions','apnSuggestions','timelineSearchSuggestions'].map(id=>[id,list(id)]));
 const c={console,stockProducts:clone(stocks),cards:[],eventProducts:[],marketVisits:[],addressBook:[],manualVendorReports:[],samples:[],todos:[],leadProductSuggestionsDirty:true,timelineSuggestionsDirty:true,
  window:{foodBrokerVendors:{canonical:value=>String(value||'').trim()}},document:{getElementById:id=>lists.get(id)||null,addEventListener(){}},
  elements:{leadDistributor:{value:'US Foods'},productSearchSuggestions:lists.get('productSearchSuggestions'),apnSuggestions:lists.get('apnSuggestions'),timelineSearchSuggestions:lists.get('timelineSearchSuggestions')},
  normalizeVendorName:value=>String(value||'').trim(),normalizeVendorLogoKey:value=>String(value||'').toLowerCase().replace(/[^a-z0-9]/g,''),normalizeProducts:card=>card.products||[],preferredLeadDistributor:()=> 'US Foods',getAccountDirectory:()=>[],getMarketVisitOperators:()=>[],getOperatorName:()=>'',resolveEventProduct:()=>null,
  escapeAttribute:value=>String(value??'').replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;').replace(/>/g,'&gt;')};
 vm.createContext(c);vm.runInContext(fs.readFileSync(path.join(root,'product-catalog.js'),'utf8'),c);
 for(const name of ['normalizeMarketDistributor','distributorMatchesStock','getProductNumberForDistributor','getLeadItemNumber','getLeadProductSuggestionProducts','getProductDirectory','getLeadProductSearchDirectory','findLeadProductSearchMatch','rebuildLeadProductSuggestions','getInputSuggestionList','refreshFocusedSuggestions','rebuildTimelineSearchSuggestions','getStockSearchText','getMarketVisitProducts','getProductsByVendor','getMarketProductCandidates','findStockProductForVendorReport','getVendorReportMainVendor','fillProductFromApn']){const source=part(app,name);if(source)vm.runInContext(source,c);}
 const visits=fs.readFileSync(path.join(root,'market-visit-layout.js'),'utf8');for(const name of ['formatVisitProductCodes','getVisitProductPickerCandidates'])vm.runInContext(part(visits,name),c);
 const k12=fs.readFileSync(path.join(root,'k12-stock.js'),'utf8');for(const name of ['k12ProductKey','getCrossStockIndex','getK12Products'])vm.runInContext(part(k12,name),c);
 const start=app.indexOf('  const getValues = (input) => {'),end=app.indexOf('\n  const positionMenu =',start);
 c.readSuggestions=vm.runInContext('(()=>{'+app.slice(start,end)+';return getValues;})()',c);
 const input=id=>({list:null,dataset:{suggestionList:id},getAttribute:()=>null});
 return {c,lists,input,values:input=>Array.from(c.readSuggestions(input),value=>typeof value==='string'?value:value.value)};
}

test('an enhanced product search with no native list rebuilds its stock suggestions on first input',()=>{
 const s=setup();s.c.refreshFocusedSuggestions({target:s.input('productSearchSuggestions')});
 assert.equal(s.c.leadProductSuggestionsDirty,false);assert.ok(s.lists.get('productSearchSuggestions').options.some(option=>option.value.includes('Simplot')));
});
test('the menu reads freshly rebuilt products before rendering the first keystroke',()=>{
 const s=setup();assert.ok(s.values(s.input('productSearchSuggestions')).some(value=>value.includes('110001')&&value.includes('Simplot')));
});
test('an already-open enhanced search sees updated stock descriptions and item numbers after invalidation',()=>{
 const s=setup(),input=s.input('productSearchSuggestions');s.values(input);
 s.c.stockProducts=s.c.stockProducts.map(item=>item.id==='usf'?{...item,description:'Updated avocado halves',apn:'119999'}:item);s.c.leadProductSuggestionsDirty=true;
 const values=s.values(input);assert.ok(values.some(value=>value.includes('Updated avocado halves')&&value.includes('119999')));assert.ok(!values.some(value=>value.includes('110001')));
});
test('stock-list replacement refreshes choices without relying on a dirty flag or reopening the form',()=>{
 const s=setup(),input=s.input('productSearchSuggestions');s.values(input);assert.equal(s.c.leadProductSuggestionsDirty,false);
 s.c.stockProducts=s.c.stockProducts.map(item=>item.id==='usf'?{...item,description:'Fresh stock update',apn:'118888'}:item);
 assert.ok(s.values(input).some(value=>value.includes('Fresh stock update')&&value.includes('118888')));
 s.c.elements.leadDistributor.value='Sysco';assert.ok(s.values(input).some(value=>value.includes('770001')));assert.ok(!s.values(input).some(value=>value.includes('118888')));
});
test('stock-only additions and removals are reflected in an already-used product search',()=>{
 const s=setup(),input=s.input('productSearchSuggestions');s.values(input);
 s.c.stockProducts=[...s.c.stockProducts.filter(item=>item.id!=='usf'),{id:'new-stock',distributor:'US Foods Anchorage',description:'New Simplot item',vendor:'Simplot',apn:'118877'}];
 const values=s.values(input);assert.ok(values.some(value=>value.includes('118877')));assert.ok(!values.some(value=>value.includes('110001')));
});
test('native inputs remain supported and unrelated suggestion lists do not build product catalogs',()=>{
 const s=setup();s.c.refreshFocusedSuggestions({target:{list:s.lists.get('apnSuggestions')}});assert.equal(s.c.leadProductSuggestionsDirty,false);
 s.c.leadProductSuggestionsDirty=true;s.c.refreshFocusedSuggestions({target:s.input('vendorSuggestions')});assert.equal(s.c.leadProductSuggestionsDirty,true);
});
test('enhanced timeline suggestions include stock entries beyond the old 500-option cutoff',()=>{
 const s=setup();s.c.stockProducts=Array.from({length:600},(_,i)=>({id:'stock-'+i,description:'Catalog item '+i,vendor:'Vendor '+i,apn:String(100000+i),distributor:'US Foods Anchorage'}));
 s.c.stockProducts.push({id:'last',description:'Zucchini avocado',vendor:'Simplot',apn:'999999',distributor:'US Foods Anchorage'});
 const values=s.values(s.input('timelineSearchSuggestions'));assert.ok(values.includes('Simplot'));assert.ok(values.includes('999999'));
});
for(const [distributor,expected,excluded] of [['US Foods','110001','770001'],['Sysco','770001','110001'],['Linford','LF100','QS100'],['Quality Sales','QS100','LF100']])test(`${distributor} lead choices use the correct stock-list item numbers`,()=>{
 const {c}=setup();const rows=c.getLeadProductSearchDirectory(distributor);assert.ok(rows.some(row=>row.number===expected));assert.ok(!rows.some(row=>row.number===excluded));
});
test('lead search indexes brand and manufacturer details without changing the selected value',()=>{
 const s=setup(),entries=s.c.readSuggestions(s.input('productSearchSuggestions')),entry=entries.find(entry=>entry.value?.includes('110001'));
 assert.ok(entry);assert.match(entry.search,/harvest fresh/i);assert.match(entry.search,/mf100/i);assert.ok(entry.value.includes('Avocado halves'));
});
for(const type of ['personal','manufacturer','foodshow','testkitchen'])test(`${type} visit/event picker resolves current stock data and excludes selected products`,()=>{
 const {c}=setup(),visit={type,vendor:type==='manufacturer'?'Simplot':'',productIds:[],newProductIds:[]};
 assert.ok(c.getVisitProductPickerCandidates(visit).some(item=>item.description==='Avocado halves'));
 c.stockProducts=c.stockProducts.map(item=>item.manufacturerNumber==='MF100'?{...item,description:'Updated avocado halves'}:item);
 assert.ok(c.getVisitProductPickerCandidates(visit).some(item=>item.description==='Updated avocado halves'));
 visit.productIds=['usf'];assert.ok(!c.getVisitProductPickerCandidates(visit).some(item=>c.window.foodBrokerProducts.same(item,c.stockProducts[0])));
});
test('K-12 and stock search retain linked distributor numbers, brands and manufacturer codes',()=>{
 const {c}=setup(),product=c.getK12Products()[0];assert.equal(product.apn,'110001');assert.equal(product.supc,'770001');assert.equal(product.k12Usf,true);assert.equal(product.k12Sysco,true);
 for(const term of ['harvest fresh','mf100','110001'])assert.ok(c.getStockSearchText(c.stockProducts[0]).includes(term));
});
test('vendor reports resolve their stock-linked vendor from the current list after changes',()=>{
 const {c}=setup();assert.equal(c.findStockProductForVendorReport({apn:'110001'}).id,'usf');assert.equal(c.findStockProductForVendorReport({supc:'770001'}).id,'sysco');
 c.stockProducts=c.stockProducts.map(item=>item.id==='usf'?{...item,vendor:'Updated stock vendor'}:item);
 assert.equal(c.getVendorReportMainVendor({apn:'110001',vendor:'Earlier vendor'}),'Updated stock vendor');
});
test('the lead item-number row fills current stock details for the chosen distributor',()=>{
 const {c}=setup(),fields={'.product-apn':{value:'770001'},'.product-description':{value:''},'.product-vendor-input':{value:''}};c.elements.leadDistributor.value='Sysco';
 c.fillProductFromApn({querySelector:selector=>fields[selector]});assert.equal(fields['.product-description'].value,'Avocado halves');assert.equal(fields['.product-vendor-input'].value,'Simplot');
});
test('Print Center rebuilds stock choices from current rows and retains only available selections',()=>{
 const {c}=setup(),source=fs.readFileSync(path.join(root,'team-print-center.js'),'utf8');
 Object.assign(c,{state:{selected:new Set(['stock:usf']),eventProducts:new Map()},allowed:()=>true,text:value=>String(value||''),productKey:product=>product._kind+':'+product.id,
  projection:(product,kind,id)=>({...product,_kind:kind,id}),refreshPrintSources(){},renderPicker(){},pageSize:60});
 for(const name of ['safeStocks','safeNewProducts','safeEvents','sortProducts','resolveStock','snapshot'])vm.runInContext(part(source,name,'  '),c);
 c.snapshot();assert.equal(c.state.stock.length,4);assert.ok(c.state.selected.has('stock:usf'));
 c.stockProducts=[...c.stockProducts.filter(item=>item.id!=='usf'),{id:'new',distributor:'US Foods Anchorage',description:'Latest catalog entry',vendor:'Simplot',apn:'112233'}];
 c.snapshot();assert.ok(c.state.stock.some(item=>item.description==='Latest catalog entry'));assert.ok(!c.state.selected.has('stock:usf'));
});

test('all workspace timeline inputs are connected to the shared stock suggestions',()=>{
 const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
 const inputs=[...html.matchAll(/<input\b[^>]*class="timeline-search-input"[^>]*>/g)];
 assert.equal(inputs.length,7);
 for(const [input] of inputs)assert.match(input,/list="timelineSearchSuggestions"/);
});

test('typing an APN and choosing a suggestion reuse one distributor catalog',()=>{
 const {c}=setup(),catalog=c.window.foodBrokerProducts;let builds=0;
 c.window.foodBrokerProducts={...catalog,choices(...args){builds++;return catalog.choices(...args);}};
 c.rebuildLeadProductSuggestions();assert.equal(builds,1);
 const fields={'.product-apn':{value:''},'.product-description':{value:''},'.product-vendor-input':{value:''}};
 for(const value of ['1','11','110','1100','11000','110001']){fields['.product-apn'].value=value;c.fillProductFromApn({querySelector:key=>fields[key]});}
 assert.equal(fields['.product-description'].value,'Avocado halves');
 assert.equal(c.findLeadProductSearchMatch('110001').number,'110001');assert.equal(builds,1);
});

test('cached catalogs refresh on stock additions, edits and removals',()=>{
 const {c}=setup();const original=c.getLeadProductSearchDirectory('US Foods');
 c.stockProducts=c.stockProducts.map(item=>item.id==='usf'?{...item,apn:'119999',description:'Updated from stock'}:item);
 const edited=c.getLeadProductSearchDirectory('US Foods');assert.notEqual(edited,original);assert.ok(edited.some(item=>item.number==='119999'&&item.description==='Updated from stock'));assert.ok(!edited.some(item=>item.number==='110001'));
 c.stockProducts=[...c.stockProducts,{id:'added',distributor:'US Foods Anchorage',vendor:'Test Bakery',description:'Fresh buns',apn:'112233'}];
 assert.ok(c.getLeadProductSearchDirectory('US Foods').some(item=>item.number==='112233'));
 c.stockProducts=c.stockProducts.filter(item=>item.id!=='added');assert.ok(!c.getLeadProductSearchDirectory('US Foods').some(item=>item.number==='112233'));
});

test('cached catalogs refresh when historical lead products change',()=>{
 const {c}=setup();c.getLeadProductSearchDirectory('US Foods');
 c.cards=[{id:'lead',distributor:'US Foods',products:[{description:'Historical product',vendor:'Test Bakery',apn:'556677'}]}];
 assert.ok(c.getLeadProductSearchDirectory('US Foods').some(item=>item.number==='556677'));
 c.cards=[];assert.ok(!c.getLeadProductSearchDirectory('US Foods').some(item=>item.number==='556677'));
});

test('distributor choices are kept separately and refresh for workspace preference changes',()=>{
 const {c}=setup();let mode='usFoods';c.window.foodBrokerWorkspace={getMode:()=>mode};
 const usf=c.getLeadProductSearchDirectory('US Foods'),sysco=c.getLeadProductSearchDirectory('Sysco');
 assert.ok(usf.some(item=>item.number==='110001'));assert.ok(sysco.some(item=>item.number==='770001'));
 assert.equal(c.getLeadProductSearchDirectory('US Foods'),usf);assert.equal(c.getLeadProductSearchDirectory('Sysco'),sysco);
 mode='sysco';assert.notEqual(c.getLeadProductSearchDirectory('US Foods'),usf);
});

test('Timeline collects all stock, lead and selected event terms without rebuilding product match catalogs',()=>{
 const s=setup(),{c}=s;let builds=0;const catalog=c.window.foodBrokerProducts;
 c.window.foodBrokerProducts={...catalog,choices(...args){builds++;return catalog.choices(...args);}};
 c.cards=[{id:'lead',distributor:'Quality Sales',products:[{description:'Historical rolls',vendor:'Test Bakery',distributorNumber:'H123'}]}];
 c.eventProducts=[{id:'new',description:'Selected event product',manufacturerNumber:'EVENT123'},{id:'unused',description:'Unused new product'}];
 c.marketVisits=[{id:'visit',name:'Vendor visit',newProductIds:['new'],productIds:['usf']}];
 const values=s.values(s.input('timelineSearchSuggestions'));
 for(const term of ['110001','770001','MF100','Historical rolls','H123','Selected event product','EVENT123'])assert.ok(values.includes(term),term);
 assert.ok(!values.includes('Unused new product'));assert.equal(builds,0);
});

test('repeated menu input reuses indexed options until the stock source changes',()=>{
 const s=setup(),input=s.input('productSearchSuggestions'),first=s.c.readSuggestions(input);
 for(let i=0;i<20;i++)assert.equal(s.c.readSuggestions(input),first);
 s.c.stockProducts=s.c.stockProducts.map(item=>item.id==='usf'?{...item,description:'Latest description'}:item);
 const fresh=s.c.readSuggestions(input);assert.notEqual(fresh,first);assert.ok(fresh.some(item=>item.value.includes('Latest description')));
});

test('Timeline menu cache refreshes for task updates even when the stock array stays the same',()=>{
 const s=setup(),input=s.input('timelineSearchSuggestions'),first=s.c.readSuggestions(input);
 assert.equal(s.c.readSuggestions(input),first);
 s.c.todos=[{id:'task',title:'Fresh task title'}];s.c.timelineSuggestionsDirty=true;
 const fresh=s.c.readSuggestions(input);assert.notEqual(fresh,first);assert.ok(fresh.some(item=>item.value==='Fresh task title'));
});

test('other dynamic suggestion lists continue reading their latest options',()=>{
 const s=setup(),other=list('otherSuggestions'),input=s.input('otherSuggestions');s.lists.set(other.id,other);
 other.innerHTML='<option value="First value"></option>';assert.deepEqual(s.values(input),['First value']);
 other.innerHTML='<option value="Changed value"></option>';assert.deepEqual(s.values(input),['Changed value']);
});

test('reopening a search after an unrelated render keeps the existing options and menu index',()=>{
 const s=setup(),input=s.input('productSearchSuggestions'),first=s.c.readSuggestions(input);
 s.c.leadProductSuggestionsDirty=true;
 assert.equal(s.c.readSuggestions(input),first);assert.equal(s.c.leadProductSuggestionsDirty,false);
});

function visitSearchSetup() {
 const {c}=setup();
 const visits=fs.readFileSync(path.join(root,'market-visit-layout.js'),'utf8');
 const events=fs.readFileSync(path.join(root,'market-events.js'),'utf8');
 vm.runInContext(part(app,'normalizeProductSearchText')+'\n'+part(visits,'createVisitProductIndex')+'\n'+part(events,'resolveEventProduct'),c);
 let preferred='US Foods',builds=0;
 c.window.foodBrokerWorkspace={getDefaultDistributor:()=>preferred};
 const visit={id:'visit',type:'personal',vendor:'',productIds:[],newProductIds:[]};
 c.marketVisits=[visit];
 c.stockProducts.push(
  {id:'south',vendor:'Test Bakery',description:'Zucchini bread',distributor:'US Foods Southeast',manufacturerNumber:'BB-901'},
  {id:'other-apn',vendor:'Test Bakery',description:'Apple bread',distributor:'Sysco',supc:'012345',apn:'123123'}
 );
 c.eventProducts=[
  {id:'new',distributor:'Not stocked',description:'New bread',vendor:'Test Bakery',apn:'100004'},
  {id:'linked',linkedStockId:'usf',description:'Old avocado'},
  {id:'locked',stockLockedAt:'2026-12-07',description:'Previously stocked'},
  {id:'matched',distributor:'Not stocked',vendor:'Simplot',manufacturerNumber:'MF100',description:'Duplicate avocado'}
 ];
 const read=c.createVisitProductIndex('visit',current=>{builds++;return c.getVisitProductPickerCandidates(current);});
 return {c,visit,read,builds:()=>builds,set:value=>{preferred=value;},ids:()=>Array.from(read().rows,row=>row.product.id)};
}

test('visit search ranks actual US Foods stock ahead of other APNs and unstocked products',()=>{
 const s=visitSearchSetup(),ids=s.ids();
 assert.deepEqual(ids.slice(0,2),['usf','south']);
 assert.ok(ids.indexOf('other-apn')>1);
 assert.equal(ids.at(-1),'new');
 assert.deepEqual(Array.from(s.read().rows,r=>r.group),[0,0,1,1,1,2]);
 assert.equal(s.read().headings[0],'US Foods stock list');
 assert.match(s.read().rows[0].text,/770001/);
 assert.ok(!ids.some(id=>['sysco','linked','locked','matched'].includes(id)));
});

test('the visit picker retains the workspace stock record for shared items and respects other workspaces',()=>{
 const s=visitSearchSetup();
 s.set('Sysco');assert.deepEqual(s.ids().slice(0,2).sort(),['other-apn','sysco']);
 assert.match(s.read().rows.find(row=>row.product.id==='sysco').text,/110001/);
 s.set('Quality Sales');assert.equal(s.ids()[0],'quality');
 s.set('');assert.equal(s.read().headings[0],'Stocked products');
 assert.equal(s.ids().at(-1),'new');assert.ok(s.read().rows.slice(0,-1).every(r=>r.group===0));
});

test('typing and clearing searches reuse one index, including matches far past the first batch',()=>{
 const s=visitSearchSetup();
 s.c.stockProducts.push(...Array.from({length:180},(_,i)=>({id:'r'+i,distributor:'US Foods Anchorage',description:'Roll '+i,apn:'880'+i})));
 const first=s.read();
 for(const value of ['r','ro','rol','roll','roll 1','roll 17','roll 179','','770001']){
  const next=s.read();
  assert.equal(next,first);
  assert.ok(next.rows.some(row=>row.text.includes(value)));
 }
 assert.equal(s.builds(),1);
 assert.ok(first.rows.findIndex(r=>r.product.id==='r179')>40);
});

test('open visit searches refresh after stock sync, shared product changes and selection changes',()=>{
 const s=visitSearchSetup();
 s.read();
 s.c.stockProducts=s.c.stockProducts.map(p=>p.id==='south'?{...p,description:'Revised bread'}:p);
 assert.ok(s.read().rows.some(r=>r.text.includes('revised bread')));
 s.c.eventProducts=[...s.c.eventProducts,{id:'shared',description:'New baguette',distributor:'Not stocked'}];
 assert.ok(s.ids().includes('shared'));
 s.visit.productIds=['sysco'];s.visit.newProductIds=['shared'];
 assert.ok(!s.ids().includes('usf'));assert.ok(!s.ids().includes('shared'));
 s.c.marketVisits=[{...s.visit,type:'manufacturer',vendor:'Simplot',productIds:[],newProductIds:[]}];
 assert.deepEqual(s.ids().filter(id=>!['new','shared'].includes(id)),['usf']);
 s.c.marketVisits=[];assert.deepEqual(s.ids(),[]);
});

test('duplicate filtering checks code conflicts and preserves a distinct pack size',()=>{
 const s=visitSearchSetup();
 s.c.stockProducts.push({...s.c.stockProducts[0],id:'large',packaging:'6/32 oz',apn:'910000'});
 s.visit.productIds=['usf'];
 assert.ok(s.ids().includes('large'));assert.ok(!s.ids().includes('sysco'));
 s.visit.productIds=[];s.visit.newProductIds=['linked'];
 assert.ok(!s.ids().includes('usf'));assert.ok(s.ids().includes('large'));
});

function workspaceSearchSetup(mode='usFoods'){
 const s=setup(),{c}=s;
 c.document.readyState='loading';c.document.querySelector=()=>null;
 c.window.addEventListener=()=>{};
 c.window.foodBrokerBaseAuth={getCurrentUser:()=>({id:mode})};
 c.localStorage={getItem:()=>JSON.stringify({mode})};
 c.setTimeout=()=>0;c.clearTimeout=()=>{};
 vm.runInContext(fs.readFileSync(path.join(root,'workspace-preferences.js'),'utf8'),c);
 s.switchWorkspace=value=>{mode=value;};
 const school=fs.readFileSync(path.join(root,'k12-stock.js'),'utf8');
 vm.runInContext(part(school,'k12PickerIndex'),c);
 return s;
}

test('workspace stock beats an APN on another list, missing numbers and new products stay searchable',()=>{
 const {c,switchWorkspace}=workspaceSearchSetup();
 const {compare}=c.window.foodBrokerProducts, workspace=c.window.foodBrokerWorkspace;
 const us={distributor:'US Foods Southeast',description:'Ziti'};
 const other={distributor:'Sysco',description:'Apple',apn:'shared',supc:'99'};
 const upcoming={distributor:'US Foods',description:'Artichoke',kind:'new',apn:'01'};
 assert.deepEqual([other,upcoming,us].sort(compare),[us,other,upcoming]);
 assert.equal(workspace.isPreferredStock({...us,distributor:'US Foods Anchorage'}),true);
 assert.equal(workspace.isPreferredStock({...other,k12Usf:true}),true);
 switchWorkspace('sysco');assert.deepEqual([us,other].sort(compare),[other,us]);
 switchWorkspace('qualitySales');assert.equal(workspace.isPreferredStock(c.stockProducts[3]),true);
 switchWorkspace('mixed');assert.deepEqual([us,other].sort(compare),[other,us]);
});

test('stock search orders the full results before paging and refreshes for filters, sync and workspace changes',()=>{
 const {c,switchWorkspace}=workspaceSearchSetup();
 c.activeStockList='all';c.stockListGroups={all:{}};
 for(const name of ['getActiveStockGroup','stockProductMatchesGroup','stockSearchIndex','getVisibleStockProducts','isSpecialOrderOnly'])vm.runInContext(part(app,name),c);
 for(const id of ['stockSearch','stockVendorFilter','stockCategoryFilter','stockDistributorFilter','stockStorageFilter','stockBrandTypeFilter'])c.elements[id]={value:''};
 c.elements.stockHideSpecialOrder={checked:false};
 c.stockProducts=[{...c.stockProducts[1],vendor:'AAA other'},...c.stockProducts.slice(2),{...c.stockProducts[0],vendor:'ZZZ preferred'}];
 const results=()=>Array.from(c.getVisibleStockProducts(),p=>p.id);
 assert.equal(results()[0],'usf');assert.equal(results().length,4);
 const index=c.stockSearchIndex();
 c.elements.stockSearch.value='770001';assert.deepEqual(results(),['sysco']);assert.equal(c.stockSearchIndex(),index);
 c.elements.stockSearch.value='';c.elements.stockDistributorFilter.value='Quality Sales';assert.deepEqual(results(),['quality']);
 c.elements.stockDistributorFilter.value='';switchWorkspace('sysco');assert.equal(results()[0],'sysco');
 c.stockProducts=c.stockProducts.filter(p=>p.id!=='sysco');assert.ok(!results().includes('sysco'));
});

test('the K-12 picker chooses the workspace record even with another list first, and matches either item number',()=>{
 const {c}=workspaceSearchSetup();
 const [us,sysco,linford]=c.stockProducts;
 c.stockProducts=[sysco,linford,{...us,k12:false}];
 const picker=c.k12PickerIndex('usFoods');
 assert.equal(picker.rows.length,2);assert.equal(picker.rows[0].product.id,'usf');
 assert.match(picker.rows[0].text,/770001/);assert.match(picker.rows[0].text,/110001/);
 c.stockProducts=[{...sysco,k12:true},linford,{...us,k12:false}];
 assert.deepEqual(Array.from(c.k12PickerIndex('usFoods').rows,row=>row.product.id),['linford']);
});

test('timeline and lead menus refresh workspace order without building a native datalist',()=>{
 const {c,values,input,lists,switchWorkspace}=workspaceSearchSetup();
 const timeline=input('timelineSearchSuggestions'), lead=input('productSearchSuggestions');
 c.elements.timelineSearches=[timeline];c.elements.productSearch=lead;
 c.stockProducts=[{...c.stockProducts[1],description:'AAA other'}, {...c.stockProducts[0],description:'ZZZ preferred'}];
 assert.equal(values(timeline)[0],'ZZZ preferred');assert.equal(lists.get('timelineSearchSuggestions').options.length,0);
 assert.match(values(lead)[0],/110001/);assert.equal(lists.get('productSearchSuggestions').options.length,0);
 switchWorkspace('sysco');assert.equal(values(timeline)[0],'AAA other');
 assert.match(values(lead)[0],/110001/);
 c.elements.leadDistributor.value='Sysco';assert.match(values(lead)[0],/770001/);
});

test('event product searches reuse a lineup until its IDs, stock, new products or workspace change',()=>{
 const {c,switchWorkspace}=workspaceSearchSetup();
 const visit={productIds:['usf'],newProductIds:['linked']};
 c.eventProducts=[{id:'linked',linkedStockId:'usf',notes:'Keep this note'}];
 const rows=()=>c.getMarketVisitProducts(visit), first=rows();
 assert.equal(rows(),first);assert.equal(first.length,1);assert.equal(first[0].id,'usf');
 assert.equal(first[0].notes,'Keep this note');
 visit.productIds.push('linford');assert.equal(rows().length,2);
 c.stockProducts=c.stockProducts.map(p=>p.id==='linford'?{...p,description:'New description'}:p);
 assert.ok(rows().some(p=>p.description==='New description'));
 c.eventProducts=[{...c.eventProducts[0],notes:'Updated'}];assert.ok(rows().some(p=>p.notes==='Updated'));
 const prior=rows();switchWorkspace('sysco');assert.notEqual(rows(),prior);
});

test('the app and support workspace use the same offline versions as their product search screens',()=>{
 const worker=fs.readFileSync(path.join(root,'service-worker.js'),'utf8').split('self.addEventListener')[0];
 const shell=vm.runInNewContext(worker+'\nAPP_SHELL;');
 const files={
  'index.html':['app.js','product-catalog.js','workspace-preferences.js','team-print-center.js','product-support-labels.js','k12-stock.js','styles.css'],
  'product-support.html':['product-support.js','product-support-labels.js']
 };
 for(const [page,names] of Object.entries(files)){
  const html=fs.readFileSync(path.join(root,page),'utf8');
  for(const name of names){
   const urls=shell.filter(url=>url.startsWith('./'+name+'?v='));
   assert.equal(urls.length,1,name);assert.ok(html.includes(urls[0].slice(2)),page+' '+name);
  }
 }
});

test('the visit search and its catalog and styles share the offline cache versions',()=>{
 const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
 const worker=fs.readFileSync(path.join(root,'service-worker.js'),'utf8').split('self.addEventListener')[0];
 const shell=vm.runInNewContext(worker+'\nAPP_SHELL;');
 for(const name of ['product-catalog.js','market-visit-favorites.js','market-visit-layout.js','visit-panels.css']){
  const urls=shell.filter(url=>url.startsWith('./'+name+'?v='));
  assert.equal(urls.length,1,name);
  assert.ok(html.includes('"'+urls[0].slice(2)+'"'),name);
 }
});
