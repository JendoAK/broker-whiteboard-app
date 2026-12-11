"use strict";

function formatVisitProductCodes(product) {
  const itemNumber = String(product.distributorNumber || '').trim();
  const mirroredNumber = product.distributor !== 'Quality Sales' && [product.apn, product.supc].some(code => itemNumber === String(code || '').trim());
  const genericItem = !/^(us\s*foods\b|sysco$)/i.test(String(product.distributor || '').trim()) && !mirroredNumber && itemNumber;
  const codes = { apn: product.apn && `APN: ${product.apn}`, supc: product.supc && `SUPC: ${product.supc}`, distributorNumber: genericItem && `Item #: ${genericItem}`, manufacturerNumber: `MF#: ${product.manufacturerNumber || '—'}` };
  const mode = window.foodBrokerWorkspace?.getNumberMode?.() || 'apn';
  const keys = mode === 'item' ? ['distributorNumber', 'apn', 'supc', 'manufacturerNumber'] : mode === 'supc' ? ['supc', 'apn', 'distributorNumber', 'manufacturerNumber'] : ['apn', 'supc', 'distributorNumber', 'manufacturerNumber'];
  return keys.map(key => codes[key]).filter(Boolean).join(' · ');
}

function renderVisitProductPrintTable(products, mode = 'mf', includeNotes = false, showProductLogos = false) {
  const choices = { mf: ['manufacturerNumber'], apn: ['apn'], supc: ['supc'], item: ['distributorNumber'], 'mf-apn': ['manufacturerNumber', 'apn'], 'mf-supc': ['manufacturerNumber', 'supc'], 'mf-item': ['manufacturerNumber', 'distributorNumber'], all: ['manufacturerNumber', 'apn', 'supc', 'distributorNumber'] };
  const keys = Array.isArray(mode) ? choices.all.filter(key => mode.includes(key)) : choices[mode] || choices.mf;
  const labels = { manufacturerNumber: 'MF#', apn: 'US Foods APN', supc: 'Sysco SUPC', distributorNumber: 'Item #' };
  const columns = ['description', ...keys, 'packaging', 'storage', ...(includeNotes ? ['notes'] : [])];
  const headers = ['Product', ...keys.map(key => labels[key]), 'Packaging', 'Storage', ...(includeNotes ? ['Notes'] : [])];
  return `<table><thead><tr>${headers.map(label => `<th>${escapeHtml(label)}</th>`).join('')}</tr></thead><tbody>${groupVisitProducts(products).map(group => `<tr class="print-vendor-heading"><th colspan="${columns.length}" style="font-size:16px;background:#e8d4ae;text-align:left;break-after:avoid">${showProductLogos ? renderProductPrintGroupHeading(group.vendor) : escapeHtml(group.vendor)}</th></tr>${group.products.map(product => `<tr>${columns.map(key => `<td>${escapeHtml(product[key] || '')}${key === 'description' && product.isNewEventProduct ? '<br><small>New · Not yet stocked</small>' : ''}</td>`).join('')}</tr>`).join('')}`).join('') || `<tr><td colspan="${columns.length}">No products selected.</td></tr>`}</tbody></table>`;
}

function renderMarketArchiveButton(visit) {
  return `<button class="edit-card market-card-action" type="button" data-market-archive="${escapeAttribute(visit.id)}">${visit.archivedAt ? "Restore" : "Archive"}</button>`;
}

function bindMarketArchiveActions(container) {
  container.querySelectorAll("[data-market-archive]").forEach(button => button.addEventListener("click", event => {
    event.preventDefault();
    event.stopPropagation();
    const visit = marketVisits.find(item => item.id === button.dataset.marketArchive);
    if (!visit) return;
    activeMarketDetailId = "";
    updateMarketVisit(visit.id, { archivedAt: visit.archivedAt ? "" : new Date().toISOString() });
    renderCalendar();
  }));
}

function renderCompactMarketVisit(panel, visit) {
  if (visit.type === "personal") return renderPersonalMarketVisit(panel, visit);
  const products = getMarketVisitProducts(visit);
  const operators = getMarketVisitOperators(visit).sort((a, b) => getMarketOperatorDisplayName(a).localeCompare(getMarketOperatorDisplayName(b)));
  const calls = getMarketVisitCalendarCalls(visit);
  panel.innerHTML = `
    <div class="market-detail-header compact-visit-header">
      <div><p class="eyebrow">${escapeHtml([visit.vendor, formatDateRange(visit.startDate, visit.endDate)].filter(Boolean).join(" · "))}</p>
        <h2>${escapeHtml(getMarketVisitDisplayName(visit))}</h2>
        ${visit.visitorName ? `<p>Regional manager: ${escapeHtml(visit.visitorName)}</p>` : ""}
      </div>
      <div class="table-actions">${renderMarketArchiveButton(visit)}${renderPersonalVisitCalendarButton(visit)}<button class="edit-card" type="button" data-detail-close>Back to Events &amp; Visits</button></div>
    </div>
    ${visit.archivedAt ? `<p class="market-section-help">Archived visit. Restore it to return it to active visits and selected personal calendars.</p>` : ""}
    <div class="compact-visit-actions" role="group" aria-label="Add to visit">
      <button class="primary-action" type="button" data-visit-add-products>Add products</button>
      <button class="primary-action" type="button" data-visit-add-call>Add call</button>
      <button class="primary-action" type="button" data-visit-add-appointment>Add appointment</button>
      <button class="primary-action" type="button" data-visit-add-operator>Add operator</button>
    </div>
    <section class="manufacturer-week-panel">
      <div class="quick-list-header market-calendar-overview-header"><div><h2 class="visit-weekly-heading">Weekly overview</h2></div>${renderMarketCalendarActions(visit)}</div>
      <div class="visit-calendar-full-width">${renderManufacturerWeekGrid(visit)}</div>
    </section>
    <div class="compact-visit-lists market-detail-tabs">
      <section class="visit-products-panel"><h3>Products</h3><div class="section-label-row"><span>${products.length} selected</span><button class="edit-card" type="button" data-view-visit-products="${escapeAttribute(visit.id)}">View product list</button><button class="edit-card" type="button" data-market-print-products="${escapeAttribute(visit.id)}">Print products</button></div>
        <div class="compact-visit-list">${products.length ? renderVisitVendorGroups(products, renderMarketProductChip) : `<div class="empty-state">Use Add products to choose what you’re showing.</div>`}</div>
      </section>
      <section class="visit-operators-panel"><h3>Operators</h3><div class="section-label-row"><span>Click an operator for products &amp; notes</span></div>
        <div class="compact-visit-list">${operators.length ? operators.map(operator => `<button class="compact-operator" type="button" data-open-visit-operator="${escapeAttribute(operator.id)}"><strong>${escapeHtml(getMarketOperatorDisplayName(operator))}</strong><span>${products.filter(product => marketProductIdsInclude(operator.productIds, product)).length} products${operator.notes ? " · Notes added" : ""}</span></button>`).join("") : `<div class="empty-state">Operators appear when you add sales calls. You can also add one directly.</div>`}</div>
      </section>
    </div>
    <details class="compact-visit-extra"><summary>Visit notes${visit.notes ? " · Notes added" : ""}</summary>${renderMarketNotesSection(visit)}</details>`;
  bindMarketDetailActions(panel, visit);
  bindMarketEventActions(panel, visit);
  panel.querySelector("[data-visit-add-products]").onclick = () => openVisitProductsDialog(visit.id);
  panel.querySelector("[data-visit-add-call]").onclick = () => openMarketCallEditor(visit.id, "", "call");
  panel.querySelector("[data-visit-add-appointment]").onclick = () => openMarketCallEditor(visit.id, "", "appointment");
  panel.querySelector("[data-visit-add-operator]").onclick = () => openVisitOperatorDialog(visit.id);
  panel.querySelectorAll("[data-open-visit-operator]").forEach(button => button.onclick = () => openVisitOperatorDialog(visit.id, button.dataset.openVisitOperator));
}

function renderPersonalMarketVisit(panel, visit) {
  const products = getMarketVisitProducts(visit);
  const operators = getMarketVisitOperators(visit);
  panel.innerHTML = `<div class="market-detail-header compact-visit-header"><div><p class="eyebrow">Personal market visit · ${escapeHtml(formatDateRange(visit.startDate, visit.endDate))}</p><h2>${escapeHtml(getMarketVisitDisplayName(visit))}</h2><p>Prepare your products, visit operators, and capture feedback.</p></div><div class="table-actions">${renderMarketArchiveButton(visit)}<button class="edit-card" type="button" data-detail-close>Back to Events &amp; Visits</button></div></div>
  ${visit.archivedAt ? '<p class="market-section-help">Archived visit. Restore it to return it to active visits.</p>' : ''}
  <div class="compact-visit-actions" role="group" aria-label="Add to visit"><button class="primary-action" type="button" data-visit-add-products>Add products</button><button class="primary-action" type="button" data-visit-add-operator>Add operator</button></div>
  <div class="compact-visit-lists market-detail-tabs"><section class="visit-products-panel"><h3>Products (${products.length})</h3><div class="section-label-row"><span>Your product list for this visit</span><button class="edit-card" type="button" data-view-visit-products="${escapeAttribute(visit.id)}">View product list</button><button class="edit-card" type="button" data-market-print-products="${escapeAttribute(visit.id)}">Print products</button></div><div class="compact-visit-list">${renderVisitVendorGroups(products, renderMarketProductChip) || '<p class="empty-state">Add the products you plan to show.</p>'}</div></section>
  <section class="visit-operators-panel"><h3>Operators (${operators.length})</h3><div class="section-label-row"><span>Click an operator to select products, write feedback, or create a lead.</span></div><div class="compact-visit-list">${operators.map(operator => `<button class="compact-operator" type="button" data-open-visit-operator="${escapeAttribute(operator.id)}"><strong>${escapeHtml(getMarketOperatorDisplayName(operator))}</strong><span>${products.filter(product => marketProductIdsInclude(operator.productIds, product)).length} products${operator.notes || Object.values(operator.productNotes || {}).some(note=>note.note) ? ' · Notes added' : ''} · Products, notes &amp; lead</span></button>`).join('') || '<p class="empty-state">Add an operator to record the products shown and their feedback.</p>'}</div></section></div>
  <details class="compact-visit-extra"><summary>Visit notes${visit.notes ? ' · Notes added' : ''}</summary>${renderMarketNotesSection(visit)}</details>`;
  bindMarketDetailActions(panel, visit);
  bindMarketEventActions(panel, visit);
  panel.querySelector('[data-visit-add-products]').onclick = () => openVisitProductsDialog(visit.id);
  panel.querySelector('[data-visit-add-operator]').onclick = () => openVisitOperatorDialog(visit.id);
  panel.querySelectorAll('[data-open-visit-operator]').forEach(button => button.onclick = () => openVisitOperatorDialog(visit.id, button.dataset.openVisitOperator));
}

function createVisitDialog(title) {
  const dialog = document.createElement("dialog");
  dialog.className = "note-dialog visit-entry-dialog";
  dialog.innerHTML = `<div class="note-form"><div class="form-header"><h2>${escapeHtml(title)}</h2><button class="icon-button" type="button" data-close-visit-entry aria-label="Close">&times;</button></div><div data-visit-entry-body></div></div>`;
  document.body.appendChild(dialog);
  dialog.querySelector("[data-close-visit-entry]").onclick = () => dialog.close();
  dialog.addEventListener("close", () => dialog.remove());
  return dialog;
}

function getVisitProductPickerCandidates(visit) {
  const source = visit.type === "manufacturer" && visit.vendor ? getProductsByVendor(visit.vendor) : stockProducts;
  const alreadyAdded = new Set(visit.newProductIds);
  const library = eventProducts.filter(product => !alreadyAdded.has(product.id));
  const preferred = window.foodBrokerWorkspace?.getDefaultDistributor?.() ?? "US Foods";
  return window.foodBrokerProducts.visitChoices(source, library, getMarketVisitProducts(visit), stockProducts,
    product => preferred && distributorMatchesStock(product, preferred));
}

// Keep the search index local to one open dialog. Stock edits, sync and visit
// changes replace their source arrays, so a new source invalidates the index.
function createVisitProductIndex(visitId, loadProducts) {
  let sources, index;
  return function read() {
    const visit = marketVisits.find(item => item.id === visitId);
    const preferred = window.foodBrokerWorkspace?.getDefaultDistributor?.() ?? "US Foods";
    const next = [stockProducts, stockProducts.length, eventProducts, eventProducts.length, visit, visit?.type,
      visit?.vendor, visit?.productIds, visit?.newProductIds, visit?.productIds?.length, visit?.newProductIds?.length, preferred];
    if (!sources || next.some((value, i) => value !== sources[i])) {
      const products = visit ? loadProducts(visit) : [];
      const headings = [preferred ? preferred + " stock list" : "Stocked products", "Other stock lists", "New products"];
      const rows = products.map(product => ({
        product, text: normalizeProductSearchText(window.foodBrokerProducts.searchable(product)),
        group: product.isNewEventProduct ? 2 : preferred && !distributorMatchesStock(product, preferred) ? 1 : 0
      }));
      index = {visit, preferred, headings, rows};
      sources = next;
    }
    return index;
  };
}

function openVisitProductsDialog(visitId) {
  if (!marketVisits.some(visit => visit.id === visitId)) return;
  const dialog = createVisitDialog("Add products");
  const body = dialog.querySelector("[data-visit-entry-body]");
  body.innerHTML = `<div class="section-label-row"><p data-visit-stock-order></p><button class="primary-action" type="button" data-create-visit-product>+ New product</button></div>
    <label><span>Search products, vendor, brand, storage, MF#, APN or SUPC</span><input type="search" data-visit-product-filter /></label>
    <div class="visit-favorite-toolbar"><button class="ghost-action" type="button" data-visit-favorites-filter aria-pressed="false">My favorites</button><p class="visit-search-summary" role="status"></p></div>
    <div class="visit-favorite-status"><span data-favorite-status role="status"></span><button type="button" class="ghost-action" data-retry-favorites hidden>Reload favorites</button></div>
    <div class="visit-product-choices"><button type="button" class="ghost-action" data-more-visit-products>Show more products</button></div>
    <p data-visit-product-message role="status"></p>
    <div class="form-actions"><button class="ghost-action" type="button" data-products-done>Done</button><button class="primary-action" type="button" data-save-visit-products>Add selected products</button></div>`;
  const selected = new Set();
  const read = createVisitProductIndex(visitId, getVisitProductPickerCandidates);
  const input = body.querySelector("[data-visit-product-filter]");
  const list = body.querySelector(".visit-product-choices");
  const more = list.querySelector("[data-more-visit-products]");
  const message = body.querySelector("[data-visit-product-message]");
  const summary = body.querySelector(".visit-search-summary");
  const favorites = window.foodBrokerVisitFavorites.forCurrentUser();
  const filter = body.querySelector("[data-visit-favorites-filter]");
  const favoriteStatus = body.querySelector("[data-favorite-status]");
  const retry = body.querySelector("[data-retry-favorites]");
  const saving = new Set();
  let favoritesOnly = false, favoritesReady = false, loadingFavorites = false;
  let current, matches = [], shown = 0;
  const updateSummary = () => {
    summary.textContent = matches.length.toLocaleString() + (matches.length === 1 ? " result" : " results") + " · " + selected.size + " selected";
  };
  // Always search the entire catalog. Only build the next batch of checkboxes
  // when the user scrolls near it or activates the keyboard-accessible button.
  function appendChoices() {
    if (shown >= matches.length) return;
    const end = Math.min(shown + 40, matches.length);
    let html = "";
    for (; shown < end; shown++) {
      const {product, group} = matches[shown];
      if (group !== matches[shown - 1]?.group) html += `<h3 class="visit-choice-heading">${escapeHtml(current.headings[group])}</h3>`;
      const details = [product.isNewEventProduct ? "New · Not yet stocked" : "Stocked", !product.isNewEventProduct && product.distributor,
        formatVisitProductCodes(product), product.vendor, product.brandName && "Brand: " + product.brandName,
        product.storage && "Storage: " + product.storage, product.packaging].filter(Boolean).join(" · ");
      const starLabel = ["Favorite " + product.description, product.packaging, product.distributor].filter(Boolean).join(", ");
      html += `<div class="visit-favorite-row"><label class="visit-product-choice"><input type="checkbox" value="${escapeAttribute(product.id)}" ${selected.has(product.id) ? "checked" : ""} /><span><strong>${escapeHtml(product.description)}</strong><small>${escapeHtml(details)}</small></span></label><button type="button" class="visit-product-star" data-visit-favorite="${shown}" aria-label="${escapeAttribute(starLabel)}"></button></div>`;
    }
    const batch = document.createElement("template");
    batch.innerHTML = html;
    updateStars(batch.content);
    more.before(batch.content);
    more.hidden = shown >= matches.length;
  }
  function renderChoices(keepPosition = false) {
    const index = read();
    const query = normalizeProductSearchText(input.value);
    let results = query ? index.rows.filter(row => row.text.includes(query)) : index.rows;
    if (favoritesOnly) results = favoritesReady ? results.filter(row => favorites.has(row.product)) : [];
    if (current === index && results.length && results.length === matches.length && results.every((row, i) => row === matches[i])) {
      if (!keepPosition) list.scrollTop = 0;
      return;
    }
    if (current !== index) {
      current = index;
      body.querySelector("[data-visit-stock-order]").textContent = current.preferred
        ? current.preferred + " stock first. Search all stock lists and new products."
        : "Choose stocked products or shared new products.";
      if (selected.size) {
        const available = new Set(current.rows.map(row => row.product.id));
        for (const id of selected) {
          if (available.has(id)) continue;
          selected.delete(id);
          const equivalent = current.rows.find(row => row.product.aliasProductIds?.includes(id));
          if (equivalent) selected.add(equivalent.product.id);
          else message.textContent = "A selected product is no longer available. Please check your selections.";
        }
      }
    }
    const previousCount = keepPosition ? shown : 0;
    const previousScroll = keepPosition ? list.scrollTop : 0;
    matches = results;
    shown = 0;
    list.replaceChildren(more);
    more.hidden = true;
    if (matches.length) {
      do { appendChoices(); } while (shown < Math.min(previousCount, matches.length));
    } else {
      let empty = "No matching products available to add. Use New product to create one.";
      if (favoritesOnly) empty = query ? "No favorites match this search in this visit." : "No favorites available to add. Turn off My favorites and star a product to save it here.";
      if (favoritesOnly && !favoritesReady) empty = "";
      if (empty) more.insertAdjacentHTML("beforebegin", `<p>${empty}</p>`);
    }
    list.scrollTop = previousScroll;
    updateSummary();
  }
  function isSaving(product) {
    return saving.has(product.id) || product.aliasProductIds?.some(id => saving.has(id));
  }
  function updateStars(container = list) {
    for (const button of container.querySelectorAll("[data-visit-favorite]")) {
      const product = matches[Number(button.dataset.visitFavorite)].product;
      const starred = favorites.has(product);
      button.setAttribute("aria-pressed", String(starred));
      button.setAttribute("aria-disabled", String(!favoritesReady || Boolean(isSaving(product))));
      button.title = starred ? "Remove from My favorites" : "Add to My favorites";
    }
  }
  function favoriteError(error, text) {
    if (!favorites.isCurrent()) return;
    favoritesReady = false;
    favoriteStatus.textContent = text;
    retry.hidden = false;
    window.foodBrokerSaveStatus?.recordError(error, {operation: "Market Visit favorites"});
  }
  async function loadFavorites() {
    if (loadingFavorites) return;
    loadingFavorites = true;
    const recovering = !retry.hidden;
    retry.hidden = true;
    favoriteStatus.textContent = "Loading favorites…";
    try {
      await favorites.load();
      favoritesReady = true;
      favoriteStatus.textContent = "";
      if (recovering) updateSaveStatus();
    } catch (error) {
      favoriteError(error, "Your favorites couldn’t be loaded.");
    } finally {
      loadingFavorites = false;
      if (dialog.open) {
        if (favoritesOnly) renderChoices(true);
        updateStars();
      }
    }
  }
  filter.onclick = () => {
    favoritesOnly = !favoritesOnly;
    filter.setAttribute("aria-pressed", String(favoritesOnly));
    renderChoices();
  };
  retry.onclick = loadFavorites;
  list.addEventListener("click", async event => {
    const button = event.target.closest("[data-visit-favorite]");
    if (!button || !favoritesReady || !favorites.isCurrent()) return;
    const product = matches[Number(button.dataset.visitFavorite)].product;
    if (isSaving(product)) return;
    const starred = !favorites.has(product);
    saving.add(product.id);
    button.setAttribute("aria-disabled", "true");
    try {
      await favorites.set(product, starred);
      if (!dialog.open || !favorites.isCurrent()) return;
      if (retry.hidden && !loadingFavorites) favoriteStatus.textContent = product.description + (starred ? " added to My favorites." : " removed from My favorites.");
      if (favoritesOnly && !starred) {
        const focused = document.activeElement;
        const focusedRow = focused?.closest(".visit-favorite-row");
        const index = Number(focusedRow?.querySelector("[data-visit-favorite]")?.dataset.visitFavorite);
        const keep = matches[index]?.product.id;
        renderChoices(true);
        if (focusedRow && list.isConnected && !focused.isConnected) {
          const next = matches.findIndex(row => row.product.id === keep);
          const row = list.querySelector(`[data-visit-favorite="${next < 0 ? Math.min(index, matches.length - 1) : next}"]`)?.closest(".visit-favorite-row");
          (row?.querySelector(focused.matches("input") ? "input" : "button") || filter).focus();
        }
      }
    } catch (error) {
      favoriteError(error, "Your star couldn’t be confirmed. Reload favorites to check it.");
    } finally {
      saving.delete(product.id);
      if (dialog.open) updateStars();
    }
  });
  list.addEventListener("change", event => {
    const box = event.target;
    if (!box.matches('input[type="checkbox"]')) return;
    if (box.checked) selected.add(box.value);
    else selected.delete(box.value);
    message.textContent = "";
    updateSummary();
  });
  list.addEventListener("scroll", () => {
    if (list.scrollHeight - list.scrollTop - list.clientHeight < 160) appendChoices();
  }, {passive: true});
  more.onclick = () => {
    const previous = more.previousElementSibling;
    appendChoices();
    const first = previous?.nextElementSibling;
    (first?.matches("h3") ? first.nextElementSibling : first)?.querySelector("input")?.focus();
  };
  input.oninput = () => renderChoices();
  const refresh = () => { if (read() !== current) renderChoices(); };
  input.addEventListener("focus", refresh);
  window.addEventListener("foodbrokerbase:workspace", refresh);
  const checkOwner = () => { if (!favorites.isCurrent() && dialog.open) dialog.close(); };
  window.addEventListener("foodbrokerbase:auth", checkOwner);
  window.addEventListener("online", loadFavorites);
  dialog.addEventListener("close", () => {
    window.removeEventListener("foodbrokerbase:workspace", refresh);
    window.removeEventListener("foodbrokerbase:auth", checkOwner);
    window.removeEventListener("online", loadFavorites);
  });
  body.querySelector("[data-products-done]").onclick = () => dialog.close();
  body.querySelector("[data-create-visit-product]").onclick = () => openNewVisitProductDialog(visitId, product => {
    renderChoices();
    message.textContent = `${product.description} added to this visit and the shared new-product library.`;
  });
  body.querySelector("[data-save-visit-products]").onclick = () => {
    refresh();
    const visit = current.visit;
    if (!visit) { message.textContent = "This visit is no longer available."; return; }
    const added = [...selected];
    if (!added.length) { message.textContent = "Select at least one product to add."; return; }
    const newIds = new Set(current.rows.filter(row => row.product.isNewEventProduct).map(row => row.product.id));
    updateMarketVisit(visit.id, { productIds: [...visit.productIds, ...added.filter(id => !newIds.has(id))], newProductIds: [...visit.newProductIds, ...added.filter(id => newIds.has(id))] });
    dialog.close();
  };
  renderChoices();
  dialog.showModal();
  input.focus();
  loadFavorites();
  return dialog;
}

function openNewVisitProductDialog(visitId, onSave) {
  const visit = marketVisits.find(item => item.id === visitId);
  if (!visit) return;
  const dialog = createVisitDialog("New product — not yet stocked");
  const body = dialog.querySelector("[data-visit-entry-body]");
  body.innerHTML = `<p>No distributor, APN or Sysco code is needed. This product will be available to the team in the shared new-product library.</p><form class="event-entry-grid visit-new-product-form">${renderEventProductFields({ vendor: visit.vendor })}<p role="alert" data-new-product-error></p><div class="form-actions"><button class="ghost-action" type="button" data-cancel-new-product>Cancel</button><button class="primary-action" type="submit">Save &amp; add to visit</button></div></form>`;
  body.querySelector("[data-cancel-new-product]").onclick = () => dialog.close();
  body.querySelector("form").onsubmit = async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('[type="submit"]');
    if (button.disabled) return;
    const message = form.querySelector('[data-new-product-error]');
    message.textContent = '';
    button.disabled = true;
    try {
      const values = Object.fromEntries(new FormData(form));
      const product = await saveNewVisitProduct(visitId, values);
      dialog.close();
      renderMarketVisits();
      onSave?.(product);
    } catch (error) {
      message.textContent = error.message || 'Product could not be saved. Please try again.';
    } finally { button.disabled = false; }
  };
  dialog.showModal();
}

function openVisitOperatorDialog(visitId, operatorId = "") {
  const visit = marketVisits.find(item => item.id === visitId);
  if (!visit) return;
  const operator = getMarketVisitOperators(visit).find(item => item.id === operatorId);
  if (operatorId && !operator) return;
  const dialog = createVisitDialog(operator ? getMarketOperatorDisplayName(operator) : "Add operator");
  dialog.classList.add("operator-products-dialog");
  const body = dialog.querySelector("[data-visit-entry-body]");
  if (operator) {
    body.innerHTML = renderMarketOperator(visit, operator);
    body.querySelector(".operator-products-name")?.remove();
    const details = body.querySelector("details");
    details.open = true;
    details.querySelector("summary").addEventListener("click", event => event.preventDefault());
    let saved = false;
    body.querySelector("[data-remove-market-operator]").addEventListener("click", event => {
      if (!confirm("Remove this operator and their scheduled sales calls from this visit?")) {
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      saved = true;
    });
    bindMarketDetailActions(body, visit);
    body.querySelector("[data-save-market-operator]").addEventListener("market-operator-saved", () => { saved = true; dialog.close(); });
    body.querySelector("[data-remove-market-operator]").addEventListener("click", () => dialog.close());
    // Closing also saves selected products, alongside the existing automatic note saves.
    dialog.addEventListener("close", () => { if (!saved) saveMarketOperatorDetails(visitId, operatorId, body); });
  } else {
    body.innerHTML = `<form><label><span>Operator / organization</span><input name="operator" list="visitNewOperatorSuggestions" required minlength="2" autocomplete="off" /></label><datalist id="visitNewOperatorSuggestions">${renderMarketOperatorSuggestionOptions()}</datalist><p role="alert" data-operator-error></p><div class="form-actions"><button class="primary-action" type="submit">Add operator</button></div></form>`;
    const operatorInput = body.querySelector('input[name="operator"]');
    operatorInput.setAttribute("data-suggestions-typing", "");
    window.foodBrokerLastVisit.afterField(operatorInput, () => ({ account: { name: operatorInput.value },
      context: { visitId, date: visit.startDate } }));
    body.querySelector("form").onsubmit = event => {
      event.preventDefault();
      const current = marketVisits.find(item => item.id === visitId);
      if (!current) return;
      const match = findOrCreateMarketOperator(body.querySelector("input").value);
      if (!match) { body.querySelector("[data-operator-error]").textContent = "Enter the operator’s name, rather than only a distributor name."; return; }
      if (!isMarketOperatorAlreadyAttached(current, match.operatorId, match.operatorName)) updateMarketVisit(visitId, { operatorLinks: [...current.operatorLinks, normalizeMarketOperatorLink({ operatorId: match.operatorId, operatorName: match.operatorName })] });
      dialog.close();
      if (current.type === "personal") {
        const savedVisit = marketVisits.find(item => item.id === visitId);
        const added = getMarketVisitOperators(savedVisit).find(item => item.operatorId === match.operatorId || normalizeOperatorKey(getMarketOperatorDisplayName(item)) === normalizeOperatorKey(match.operatorName));
        if (added) openVisitOperatorDialog(visitId, added.id);
      }
    };
  }
  dialog.showModal();
}

function openVisitProductOverview(visitId) {
  const dialog = createVisitDialog("View product list");
  dialog.style.width = "min(1100px, 94vw)";
  const body = dialog.querySelector('[data-visit-entry-body]');
  body.innerHTML = '<p>Click a product for details and stock options. New products have an Edit button.</p><input type="search" aria-label="Search event products" placeholder="Search product, brand, storage or product code" style="width:100%;margin-bottom:12px"><div data-product-overview-list></div>';
  const read = createVisitProductIndex(visitId, getMarketVisitProducts);
  const input = body.querySelector('input[type=search]');
  const list = body.querySelector('[data-product-overview-list]');
  let index, groups, rowsById;
  function buildRows(next) {
    index = next;
    const {rows, visit, headings} = index;
    const kitchen = visit?.type === 'testkitchen';
    rowsById = new Map(rows.map(row => [row.product.id, row]));
    list.innerHTML = headings.map((heading, group) => {
      const products = rows.filter(row => row.group === group).map(row => row.product);
      if (!products.length) return '';
      const renderRow = product => (kitchen ? '<div class="kitchen-product-with-note">' : '') +
        renderEventSelectedProduct(product, {visitId, removeAttribute: 'data-overview-remove'}) +
        renderKitchenProductNote(visit, product) + (kitchen ? '</div>' : '');
      return '<section data-stock-section><h3 class="visit-choice-heading">' + escapeHtml(heading) + '</h3>' +
        renderVisitVendorGroups(products, renderRow, kitchen) + '</section>';
    }).join('') + '<p data-empty-overview hidden>No matching products.</p>';
    groups = Array.from(list.querySelectorAll('[data-stock-section]'), section => ({
      section,
      vendors: Array.from(section.querySelectorAll('.visit-vendor-group'), vendor => ({
        vendor,
        items: Array.from(vendor.querySelectorAll('[data-overview-remove]'), button => ({
          text: rowsById.get(button.dataset.overviewRemove).text,
          element: button.closest(kitchen ? '.kitchen-product-with-note' : '.event-product-row')
        }))
      }))
    }));
  }
  function render() {
    const next = read();
    if (index !== next) buildRows(next);
    const query = normalizeProductSearchText(input.value);
    let found = false;
    for (const {section, vendors} of groups) {
      let inSection = false;
      for (const {vendor, items} of vendors) {
        let inVendor = false;
        for (const {element, text} of items) {
          const match = !query || text.includes(query);
          if (element.hidden === match) element.hidden = !match;
          if (match) inVendor = true;
        }
        vendor.hidden = !inVendor;
        if (inVendor) inSection = true;
      }
      section.hidden = !inSection;
      if (inSection) found = true;
    }
    list.querySelector('[data-empty-overview]').hidden = found;
  }
  list.addEventListener('click', event => {
    const button = event.target.closest('[data-overview-remove]');
    if (!button) return;
    const next = read();
    if (next !== index) render();
    const product = rowsById.get(button.dataset.overviewRemove)?.product;
    const current = index.visit;
    if (!current || !product) return;
    const aliases = new Set([product.id, ...(product.aliasProductIds || [])]);
    updateMarketVisit(current.id, {
      productIds: current.productIds.filter(id => !aliases.has(id)),
      newProductIds: current.newProductIds.filter(id => !aliases.has(id)),
      operatorLinks: current.operatorLinks.map(link => ({...link, productIds:link.productIds.filter(id => !aliases.has(id))})),
      calls: current.calls.map(call => ({...call, productIds:call.productIds.filter(id => !aliases.has(id))}))
    });
    render();
  });
  input.addEventListener('input', render);
  input.addEventListener('focus', render);
  document.addEventListener('event-product-saved', render);
  window.addEventListener('foodbrokerbase:workspace', render);
  dialog.addEventListener('close', () => {
    document.removeEventListener('event-product-saved', render);
    window.removeEventListener('foodbrokerbase:workspace', render);
  });
  render(); dialog.showModal();
}
document.addEventListener('click', event => {
  const button = event.target.closest('[data-view-visit-products]');
  if (button) openVisitProductOverview(button.dataset.viewVisitProducts);
});

async function saveNewVisitProduct(visitId, values) {
  const current = marketVisits.find(item => item.id === visitId);
  if (!current) throw new Error('This visit is no longer available. Reopen the visit and try again.');
  if (!String(values.description || '').trim() || !String(values.vendor || '').trim()) throw new Error('Enter a product description and vendor.');
  const product = normalizeEventProduct({...values, distributor:'Not stocked', description:values.description.trim(),vendor:values.vendor.trim()});
  stampSharedRecord(product,'Created');
  const previousProducts = eventProducts, previousVisits = marketVisits;
  const nextVisit = normalizeMarketVisit({...current,newProductIds:[...(current.newProductIds || []),product.id],updatedAt:new Date().toISOString()});
  if (nextVisit.type !== 'personal') stampSharedRecord(nextVisit,'Updated');
  eventProducts = [...eventProducts,product];
  marketVisits = marketVisits.map(item => item.id === visitId ? nextVisit : item);
  try {
    try { persistEventProducts(); persistMarketVisits(); }
    catch (error) {
      if (!cloudSyncReady || !getCloudClient() || !getCloudUser()) throw new Error('Browser storage is unavailable. Connect and finish cloud sync, then try again. Your form is still here.');
      const saved = await saveCloudSections([eventProductStorageKey,marketVisitStorageKey]);
      if (!saved) throw new Error(lastCloudError || 'Cloud save failed. Check your connection and try again.');
      window.foodBrokerSaveStatus?.recoverSections([eventProductStorageKey,marketVisitStorageKey]);
    }
  } catch (error) {
    eventProducts = previousProducts; marketVisits = previousVisits;
    try { localStorage.setItem(eventProductStorageKey,JSON.stringify(previousProducts)); localStorage.setItem(marketVisitStorageKey,JSON.stringify(previousVisits)); } catch {}
    window.foodBrokerSaveStatus?.recordError(error, { operation: "Save new product and visit", section: eventProductStorageKey, localFailure: true });
    throw error;
  }
  return product;
}

function groupVisitProducts(products) {
  const groups = new Map();
  products.forEach(product => {
    const vendor = String(product.vendor || '').trim() || 'Other products';
    const key = vendor.toLocaleLowerCase();
    if (!groups.has(key)) groups.set(key, {vendor, products: []});
    groups.get(key).products.push(product);
  });
  return [...groups.values()].sort((a,b)=>a.vendor.localeCompare(b.vendor,undefined,{sensitivity:'base'})).map(group => ({...group,products:[...group.products].sort(window.foodBrokerProducts.compare)}));
}
function renderVisitVendorGroups(products, renderProduct, showNotes = false) {
  return groupVisitProducts(products).map(group => '<div class="visit-vendor-group"><h4 class="visit-vendor-heading' + (showNotes ? ' with-notes' : '') + '"><span>' + escapeHtml(group.vendor) + '</span>' + (showNotes ? '<small>Notes</small>' : '') + '</h4>' + group.products.map(product => renderProduct({...product, vendor:'', brandName: String(product.brandName || '').trim().toLowerCase() === group.vendor.toLowerCase() ? '' : product.brandName})).join('') + '</div>').join('');
}

