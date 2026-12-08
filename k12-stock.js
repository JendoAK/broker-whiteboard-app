"use strict";
function k12ProductKey(product) {
  const vendor=String(product.vendor||'').trim().toLowerCase();
  const number=String(product.manufacturerNumber||'').trim().toLowerCase();
  return vendor && number && !['n/a','na','none','tbd','seasonal only'].includes(number) ? JSON.stringify([vendor,number]) : 'id:'+product.id;
}
function getCrossStockIndex() {
  const index=new Map();
  stockProducts.forEach(product=>{
    const key=k12ProductKey(product);
    if(key.startsWith('id:') || product.so==='Yes')return;
    const distributor=normalizeMarketDistributor(product.distributor);
    if(!['US Foods','Sysco','Linford','Quality Sales'].includes(distributor))return;
    if(!distributor)return;
    if(!index.has(key))index.set(key,new Set());
    index.get(key).add(distributor);
  });
  return index;
}
function renderCrossStockCheck(product,index) {
  const current=({usFoods:'US Foods',sysco:'Sysco',linford:'Linford',qualitySales:'Quality Sales'})[activeStockList];
  if(!current)return '';
  const others=[...(index?.get(k12ProductKey(product))||[])].filter(distributor=>distributor!==current);
  return others.map(other=>'<span class="cross-stock-check" title="Matched manufacturer and MF# in the '+escapeAttribute(other)+' stock list">✓ Also stocked with '+escapeHtml(other)+'</span>').join('');
}
function getK12Products() {
  const families=new Map();
  stockProducts.forEach(product=>{const key=k12ProductKey(product);if(!families.has(key))families.set(key,[]);families.get(key).push(product);});
  return [...families.values()].filter(items=>items.some(item=>item.k12)).map(items=>{
    const base=items.find(item=>item.k12);
    const usf=items.filter(item=>/^US Foods/i.test(item.distributor));const sysco=items.filter(item=>item.distributor==='Sysco');
    const qualitySales=items.filter(item=>normalizeMarketDistributor(item.distributor)==='Quality Sales');
    const linford=items.filter(item=>item.distributor==='Linford');
    const codes=(items,key)=>[...new Set(items.map(item=>item[key]).filter(Boolean))].join(', ');
    const special=items.filter(item=>item.so==='Yes');
    const specialOnly=special.length>0&&!items.some(item=>item.distributor!=='Not stocked'&&item.so!=='Yes');
    return {...base,apn:codes(items,'apn'),supc:codes(items,'supc'),k12QualitySalesNumber:codes(qualitySales,'distributorNumber'),so:specialOnly?'Yes':'',k12Usf:usf.some(item=>item.so!=='Yes'),k12Sysco:sysco.some(item=>item.so!=='Yes'),k12QualitySales:qualitySales.some(item=>item.so!=='Yes'),k12Linford:linford.some(item=>item.so!=='Yes'),k12SpecialOrder:special.length>0,k12SpecialOrderOnly:specialOnly,k12SpecialOrderDistributors:[...new Set(special.map(item=>item.distributor))]};
  });
}
function renderK12Stocking(product) {
  if(activeStockList!=='k12')return '';
  return '<div class="k12-stocking">'+[product.k12Usf?'✓ US Foods':'US Foods: not stocked',product.k12Sysco?'✓ Sysco':'Sysco: not stocked',product.k12QualitySales?'✓ Quality Sales':'Quality Sales: not stocked',product.k12Linford?'✓ Linford':'',product.k12SpecialOrder?'Special-order listing':''].filter(Boolean).map(text=>'<span>'+escapeHtml(text)+'</span>').join('')+'</div>';
}
function k12PickerIndex(mode) {
  const included = new Set(stockProducts.filter(product => product.k12).map(k12ProductKey));
  const families = new Map();
  const split = mode && mode !== "mixed" && Boolean(window.foodBrokerWorkspace?.isPreferredStock);
  for (const product of stockProducts) {
    const key = k12ProductKey(product);
    if (included.has(key)) continue;
    const row = families.get(key);
    if (row) {
      row.text += " " + getStockSearchText(product);
      if (window.foodBrokerProducts.compare(product, row.product) < 0) row.product = product;
    } else families.set(key, {key, product, text: getStockSearchText(product)});
  }
  const rows = [...families.values()].sort((a,b) => window.foodBrokerProducts.compare(a.product, b.product));
  if (split) for (const row of rows) row.other = !window.foodBrokerWorkspace.isPreferredStock(row.product, mode);
  return {source: stockProducts, mode, rows, families, split};
}

function openK12ProductPicker() {
  const dialog = createVisitDialog('Choose school products');
  const body = dialog.querySelector('[data-visit-entry-body]');
  body.innerHTML='<p>Select products to include in K-12. Matched manufacturer numbers will show availability and item numbers across distributor lists.</p><input type="search" aria-label="Search stock products" placeholder="Search product, vendor, MF#, APN, SUPC or item #"><div class="visit-product-choices" data-k12-choices></div><button type="button" class="primary-action" data-k12-save>Add selected to K-12</button>';
  const selected = new Set();
  const search = body.querySelector('input');
  const list = body.querySelector('[data-k12-choices]');
  let index, previous;
  function refresh() {
    const mode = window.foodBrokerWorkspace?.getMode?.();
    if (index?.source === stockProducts && index.mode === mode) return;
    index = k12PickerIndex(mode);
    previous = null;
  }
  function render() {
    refresh();
    const query = search.value.toLowerCase().trim();
    const rows = index.rows.filter(row => !query || row.text.includes(query));
    if (previous && previous.length === rows.length && rows.every((row,i) => row === previous[i])) return;
    previous = rows;
    let lastTier;
    showProductPages(list, rows, (page, more) => {
      const html = page.map(({key, product, other}) => {
        let heading = "";
        if (index.split && lastTier !== other) {
          const title = other ? "Other stock lists" : window.foodBrokerWorkspace.getDefaultDistributor() + " stock list";
          heading = '<div class="visit-choice-heading">' + escapeHtml(title) + '</div>';
          lastTier = other;
        }
        const details = [product.vendor, product.distributor, "MF# " + (product.manufacturerNumber || "Not assigned"),
          product.apn && "APN " + product.apn, product.supc && "SUPC " + product.supc,
          product.distributorNumber && "Item # " + product.distributorNumber].filter(Boolean).join(" · ");
        return heading + '<label class="visit-product-choice"><input type="checkbox" data-family="' + escapeAttribute(key) +
          '" value="' + escapeAttribute(product.id) + '"' + (selected.has(key) ? ' checked' : '') +
          '><span><strong>' + escapeHtml(product.description) + '</strong><small>' + escapeHtml(details) + '</small></span></label>';
      }).join("");
      more.insertAdjacentHTML("beforebegin", html);
    });
    if (!rows.length) list.innerHTML = '<p>No matching products to add.</p>';
  }
  list.onchange = ({target}) => {
    const key = target.dataset.family;
    if (key) target.checked ? selected.add(key) : selected.delete(key);
  };
  search.oninput = render;
  dialog.addEventListener("close", () => list.productObserver?.disconnect());
  body.querySelector('[data-k12-save]').onclick = () => {
    refresh();
    const ids = new Set([...selected].map(key => index.families.get(key)?.product.id).filter(Boolean));
    if (!ids.size) { render(); return; }
    const before = stockProducts;
    stockProducts = before.map(product => ids.has(product.id)
      ? stampSharedRecord({...product, k12:true, updatedAt:new Date().toISOString()}, 'Added to K-12') : product);
    if (!persistStockProducts()) { stockProducts = before; return; }
    renderStockLists();
    dialog.close();
  };
  render();
  dialog.showModal();
}
window.addEventListener('DOMContentLoaded',()=>document.getElementById('chooseK12Products').onclick=openK12ProductPicker);
