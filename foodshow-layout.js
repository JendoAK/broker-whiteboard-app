"use strict";

const foodshowVendorStatuses = {
  pending: "Awaiting update",
  invited: "Invited",
  confirmed: "Confirmed attending",
  declined: "Not attending"
};
const foodshowVendorChecklist = {
  saveTheDateEmailed: "Save the date emailed",
  productsConfirmed: "Products confirmed",
  posSubmitted: "POS submitted",
  electricSubmitted: "Electric submitted"
};

function normalizeFoodshowVendors(value) {
  if (!Array.isArray(value)) return [];
  const vendors = new Map();
  for (const entry of value) {
    const vendor = normalizeVendorName(entry?.vendor);
    if (!vendor) continue;
    // The same vendor gets the same row ID when two people add it to a show.
    const id = vendor.normalize("NFKC").replace(/[‘’]/g, "'").replace(/\s+/g, " ").toLowerCase();
    vendors.set(id, {
      id,
      vendor,
      status: Object.hasOwn(foodshowVendorStatuses, entry.status) ? entry.status : "pending",
      manager: String(entry.manager || "").trim(),
      notes: String(entry.notes || "").trim(),
      boothNumber: String(entry.boothNumber ?? "").trim(),
      boothStaff: String(entry.boothStaff || "").trim(),
      ...Object.fromEntries(Object.keys(foodshowVendorChecklist)
        .filter(field => entry[field] === true).map(field => [field, true]))
    });
  }
  return [...vendors.values()];
}

function foodshowVendorStatusOptions(status) {
  return Object.entries(foodshowVendorStatuses).map(([value, label]) =>
    `<option value="${value}"${value === status ? " selected" : ""}>${label}</option>`
  ).join("");
}

function renderFoodshowVendors(visit) {
  const vendors = [...visit.participatingVendors].sort((a, b) => a.vendor.localeCompare(b.vendor));
  const hasAttendingVendors = vendors.some(entry => entry.status === "confirmed");
  const counts = [
    ["confirmed", "confirmed"],
    ["invited", "invited"],
    ["pending", "awaiting update"],
    ["declined", "not attending"]
  ].map(([status, label]) => {
    const count = vendors.filter(entry => entry.status === status).length;
    return count ? `${count} ${label}` : "";
  }).filter(Boolean);
  const checklistLabels = Object.entries(foodshowVendorChecklist);
  const rows = vendors.map(entry => {
    const name = escapeAttribute(entry.vendor);
    const id = escapeAttribute(entry.id);
    const checks = checklistLabels.map(([field, label]) => `<label class="foodshow-roster-check">
      <input type="checkbox" data-foodshow-vendor-field="${field}" data-foodshow-vendor-id="${id}" aria-label="${label} for ${name}"${entry[field] ? " checked" : ""} />
      <span>${label}</span>
    </label>`);
    return `<li class="foodshow-roster-row">
      <div class="foodshow-roster-vendor">
        <strong>${escapeHtml(entry.vendor)}</strong>
        ${entry.manager ? `<small>Regional manager: ${escapeHtml(entry.manager)}</small>` : ""}
        ${entry.notes ? `<small class="foodshow-prose">${escapeHtml(entry.notes)}</small>` : ""}
      </div>
      <div class="foodshow-roster-booth">
        ${entry.boothNumber ? `<strong>Booth ${escapeHtml(entry.boothNumber)}</strong>` : '<small>No booth assigned</small>'}
        ${entry.boothStaff ? `<small>Covering: ${escapeHtml(entry.boothStaff)}</small>` : ""}
      </div>
      <label class="foodshow-roster-coming"><span>Coming</span>
        <select data-foodshow-vendor-field="status" data-foodshow-vendor-id="${id}" data-status="${entry.status}" aria-label="Coming status for ${name}">
          ${foodshowVendorStatusOptions(entry.status)}
        </select>
      </label>
      ${checks.join("")}
      <button class="edit-card" type="button" data-foodshow-vendor-edit="${id}" aria-label="Edit ${name} participation">Edit</button>
    </li>`;
  }).join("");
  return `<section class="foodshow-roster" aria-labelledby="foodshowRosterHeading">
    <div class="foodshow-section-heading">
      <div><h3 id="foodshowRosterHeading">Participating vendors</h3>${counts.length ? `<p>${counts.join(" · ")}</p>` : ""}</div>
      <div class="market-section-actions">
        <button class="edit-card" type="button" data-foodshow-vendor-print${hasAttendingVendors ? "" : ' disabled title="Mark a vendor Confirmed attending to print."'}>Print attending vendors</button>
        <button class="edit-card" type="button" data-foodshow-vendor-print-full${vendors.length ? "" : ' disabled title="Add a vendor to print the checklist."'}>Print full checklist</button>
        <button class="primary-action" type="button" data-foodshow-vendor-add>+ Add vendor</button>
      </div>
    </div>
    <p class="foodshow-roster-error" data-foodshow-vendor-error role="alert" hidden></p>
    ${rows ? `<div class="foodshow-roster-labels" aria-hidden="true">
      <span>Vendor</span><span>Booth assignment</span><span>Coming</span><span>Save the date emailed</span>
      <span>Products confirmed</span><span>POS submitted</span><span>Electric submitted</span><span></span>
    </div><ul class="foodshow-roster-list" role="list">${rows}</ul>` : '<p class="foodshow-empty">Add vendors as regional managers send their updates.</p>'}
  </section>`;
}

function saveFoodshowVendors(visit, vendors, errorMessage) {
  try {
    updateMarketVisit(visit.id, { participatingVendors: vendors });
    return true;
  } catch (error) {
    errorMessage.textContent = error.name === "QuotaExceededError"
      ? "Browser storage is full. Free up space and try saving this vendor again."
      : "Could not save this vendor change. Please try again.";
    errorMessage.hidden = false;
    return false;
  }
}

function bindFoodshowVendors(panel, visitId) {
  panel.querySelector("[data-foodshow-vendor-print]").onclick = () => printFoodshowVendors(visitId);
  panel.querySelector("[data-foodshow-vendor-print-full]").onclick = () => printFoodshowVendors(visitId, { fullChecklist: true });
  panel.querySelector("[data-foodshow-vendor-add]").onclick = () => openFoodshowVendor(visitId);
  panel.querySelectorAll("[data-foodshow-vendor-edit]").forEach(button => {
    button.onclick = () => openFoodshowVendor(visitId, button.dataset.foodshowVendorEdit);
  });
  panel.querySelectorAll("[data-foodshow-vendor-field]").forEach(control => {
    control.onchange = () => {
      const visit = marketVisits.find(item => item.id === visitId && item.type === "foodshow");
      const { foodshowVendorId: id, foodshowVendorField: field } = control.dataset;
      const entry = visit?.participatingVendors.find(item => item.id === id);
      if (!entry) return;
      const checklistField = Object.hasOwn(foodshowVendorChecklist, field);
      const value = checklistField ? control.checked : control.value;
      if (!checklistField && (field !== "status" || !Object.hasOwn(foodshowVendorStatuses, value))) return;
      const previousValue = checklistField ? Boolean(entry[field]) : entry.status;
      if (previousValue === value) return;
      const vendors = visit.participatingVendors.map(item =>
        item.id === id ? { ...item, [field]: value } : item
      );
      if (saveFoodshowVendors(visit, vendors, panel.querySelector("[data-foodshow-vendor-error]"))) {
        panel.querySelector(`[data-foodshow-vendor-id="${CSS.escape(id)}"][data-foodshow-vendor-field="${field}"]`)?.focus({ preventScroll: true });
      } else if (checklistField) {
        control.checked = Boolean(entry[field]);
      } else {
        control.value = entry.status;
      }
    };
  });
}

function printFoodshowVendors(visitId, { fullChecklist = false } = {}) {
  const visit = marketVisits.find(item => item.id === visitId && item.type === "foodshow");
  if (!visit) return;
  const vendors = fullChecklist
    ? [...visit.participatingVendors]
    : visit.participatingVendors.filter(entry => entry.status === "confirmed");
  if (!vendors.length) return;
  const byVendor = (a, b) => a.vendor.localeCompare(b.vendor, undefined, { sensitivity: "base" });
  if (fullChecklist) {
    vendors.sort(byVendor);
  } else {
    vendors.sort((a, b) => {
      if (Boolean(a.boothNumber) !== Boolean(b.boothNumber)) return a.boothNumber ? -1 : 1;
      return a.boothNumber.localeCompare(b.boothNumber, undefined, { numeric: true, sensitivity: "base" })
        || byVendor(a, b);
    });
  }
  const columns = [
    { label: "Vendor", width: fullChecklist ? 18 : 38 },
    { label: "Booth number", width: fullChecklist ? 11 : 20, value: entry => entry.boothNumber || "Unassigned" },
    { label: "Who’s covering the booth", width: fullChecklist ? 18 : 42, value: entry => entry.boothStaff || "Unassigned" }
  ];
  if (fullChecklist) {
    columns.push({ label: "Coming", width: 13, value: entry => foodshowVendorStatuses[entry.status] });
    for (const [field, label] of Object.entries(foodshowVendorChecklist)) {
      columns.push({ label, width: 10, check: true, value: entry => entry[field] ? "Yes" : "No" });
    }
  }
  const dataColumns = columns.slice(1);
  const name = escapeHtml(visit.name || "Food show");
  const details = [formatDateRange(visit.startDate, visit.endDate), visit.location].filter(Boolean).join(" · ");
  const title = fullChecklist ? "Full vendor checklist" : "Attending vendors";
  const vendorCount = `${vendors.length} ${fullChecklist ? "" : "confirmed attending "}vendor${vendors.length === 1 ? "" : "s"}`;
  const summary = fullChecklist ? `${title} · ${vendorCount}` : vendorCount;
  const rows = vendors.map(entry => `<tr>
    <th scope="row">${escapeHtml(entry.vendor)}</th>
    ${dataColumns.map(column => `<td${column.check ? ' class="check-cell"' : ""}>${escapeHtml(column.value(entry))}</td>`).join("")}
  </tr>`).join("");
  openPrintWindow(`<!doctype html>
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <title>${name} · ${title}</title>
        <style>
          @page { size: letter ${fullChecklist ? "landscape" : "portrait"}; margin: 0.6in; }
          @media screen { body { max-width: ${fullChecklist ? 10 : 8}in; margin: 24px auto; padding: 0 18px; } }
          body { color: #191919; font: ${fullChecklist ? 10 : 11}pt/1.35 Arial, sans-serif; }
          header { margin-bottom: 16px; break-after: avoid; }
          h1 { margin: 0 0 4px; font-size: 20pt; overflow-wrap: anywhere; }
          p { margin: 4px 0; overflow-wrap: anywhere; }
          table { width: 100%; border-collapse: collapse; table-layout: fixed; text-align: left; }
          thead { display: table-header-group; }
          tr { break-inside: avoid; }
          th, td { padding: 7px ${fullChecklist ? 6 : 8}px; border: 1px solid #777; vertical-align: top; overflow-wrap: anywhere; }
          thead th { background: #eee; }
          .check-cell { text-align: center; }
        </style>
      </head>
      <body>
        <header>
          <h1>${name}</h1>
          ${details ? `<p>${escapeHtml(details)}</p>` : ""}
          <p>${summary}</p>
        </header>
        <table aria-label="${fullChecklist ? title : "Confirmed attending vendors"}">
          <colgroup>${columns.map(column => `<col style="width:${column.width}%" />`).join("")}</colgroup>
          <thead><tr>${columns.map(column => `<th scope="col"${column.check ? ' class="check-cell"' : ""}>${escapeHtml(column.label)}</th>`).join("")}</tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </body>
    </html>`, { logoChosen: true });
}

function openFoodshowVendor(visitId, vendorId = "") {
  const visit = marketVisits.find(item => item.id === visitId && item.type === "foodshow");
  if (!visit) return;
  const entry = visit.participatingVendors.find(item => item.id === vendorId);
  if (vendorId && !entry) return;
  const vendorChoices = window.foodBrokerVendors.options([
    ...getVendorOptions(),
    ...stockProducts.map(item => item.vendor),
    ...eventProducts.map(item => item.vendor)
  ]);
  const editableFields = ["vendor", "status", "boothNumber", "boothStaff", "manager", "notes"];
  const fields = `
    <label><span>Vendor</span><input name="vendor" list="foodshowVendorNames" required maxlength="160" value="${escapeAttribute(entry?.vendor || "")}" /></label>
    <datalist id="foodshowVendorNames">${vendorChoices.map(vendor => `<option value="${escapeAttribute(vendor)}"></option>`).join("")}</datalist>
    <label><span>Status</span><select name="status">${foodshowVendorStatusOptions(entry?.status || "pending")}</select></label>
    <div class="field-grid">
      <label><span>Booth number</span><input name="boothNumber" maxlength="40" value="${escapeAttribute(entry?.boothNumber || "")}" /></label>
      <label><span>Who’s covering the booth</span><input name="boothStaff" maxlength="160" value="${escapeAttribute(entry?.boothStaff || "")}" /></label>
    </div>
    <label><span>Regional manager (optional)</span><input name="manager" maxlength="160" value="${escapeAttribute(entry?.manager || "")}" /></label>
    <label><span>Notes (optional)</span><textarea name="notes" maxlength="1000" rows="3">${escapeHtml(entry?.notes || "")}</textarea></label>
    <p class="foodshow-roster-error" data-foodshow-vendor-error role="alert" hidden></p>
    ${entry ? '<div><button class="edit-card" type="button" data-foodshow-vendor-remove>Remove vendor</button></div>' : ""}`;
  const dialog = foodshowForm(entry ? "Edit vendor participation" : "Add participating vendor", fields, data => {
    const current = marketVisits.find(item => item.id === visitId && item.type === "foodshow");
    const original = current?.participatingVendors.find(item => item.id === vendorId);
    if (!current || (vendorId && !original)) return showError("This entry is no longer available. Close this window to see the latest list.");
    const draft = { ...original };
    for (const field of editableFields) {
      const value = data.get(field).trim();
      if (!entry || value !== entry[field]) draft[field] = value;
    }
    const [saved] = normalizeFoodshowVendors([draft]);
    if (!saved) return showError("Enter a vendor name.");
    if (current.participatingVendors.some(item => item.id === saved.id && item.id !== vendorId)) {
      return showError("This vendor is already on the list. Edit its existing entry.");
    }
    if (original && editableFields.every(field => original[field] === saved[field])) return true;
    const vendors = current.participatingVendors.filter(item => item.id !== vendorId);
    return saveFoodshowVendors(current, [...vendors, saved], errorMessage);
  });
  const errorMessage = dialog.querySelector("[data-foodshow-vendor-error]");
  function showError(message) {
    errorMessage.textContent = message;
    errorMessage.hidden = false;
    return false;
  }
  const remove = dialog.querySelector("[data-foodshow-vendor-remove]");
  if (remove) remove.onclick = () => {
    const current = marketVisits.find(item => item.id === visitId && item.type === "foodshow");
    const existing = current?.participatingVendors.find(item => item.id === vendorId);
    if (!existing) return showError("This entry is no longer available. Close this window to see the latest list.");
    if (!confirm(`Remove ${existing.vendor} from this food show’s vendor list?`)) return;
    if (saveFoodshowVendors(current, current.participatingVendors.filter(item => item.id !== vendorId), errorMessage)) dialog.close();
  };
}

function normalizeFoodshowConversation(value) {
  const item = value || {};
  return { contactId: String(item.contactId || ''), contactOperatorId: String(item.contactOperatorId || ''), contactSlot: String(item.contactSlot || ''), operatorId: String(item.operatorId || ''), category: String(item.category || 'Other'), id: String(item.id || crypto.randomUUID()), name: String(item.name || ''), organization: String(item.organization || ''), role: String(item.role || ''), contact: String(item.contact || ''), notes: String(item.notes || ''), followUp: String(item.followUp || ''), interests: Array.isArray(item.interests) ? item.interests.map(product => ({ id: String(product.id || ''), description: String(product.description || ''), vendor: String(product.vendor || ''), distributor: String(product.distributor || ''), distributorNumber: String(product.distributorNumber || ''), apn: String(product.apn || ''), supc: String(product.supc || ''), manufacturerNumber: String(product.manufacturerNumber || '') })) : [] };
}
function foodshowPrepText(visit, product) {
  const prep = getMarketProductNote(visit, product);
  return [prep.preparation, prep.recipe && `Recipe: ${prep.recipe}`, prep.equipment && `Equipment: ${prep.equipment}`, prep.note, prep.onHand && "On hand", prep.ordered && "Ordered"].filter(Boolean).join('\n');
}
function renderFoodshow(panel, visit) {
  const products = getMarketVisitProducts(visit);
  const groups = groupVisitProducts(products);
  panel.innerHTML = `<div class="foodshow-workspace" data-foodshow-visit="${escapeAttribute(visit.id)}">
    <header class="foodshow-hero market-detail-header"><div><h2>${escapeHtml(visit.name)}</h2><p>${escapeHtml([formatDateRange(visit.startDate, visit.endDate), [visit.startTime, visit.endTime].filter(Boolean).join(" – "), visit.location].filter(Boolean).join(' · '))}</p>${visit.foodshowAudience ? `<p>${escapeHtml(visit.foodshowAudience)}</p>` : ''}</div><div class="market-section-actions">${renderPersonalVisitCalendarButton(visit)}<button class="primary-action" type="button" data-table-planner>Table layouts</button><button class="edit-card" data-event-edit type="button">Edit event</button><button class="edit-card" type="button" data-foodshow-details>Edit audience</button><button class="edit-card" data-detail-print type="button">Print event</button><button class="edit-card" data-detail-close type="button">Back to events</button></div></header>
    ${renderFoodshowVendors(visit)}
    <section class="foodshow-products"><div class="foodshow-section-heading"><div><h3>Products</h3><p class="event-product-list-help">Click a product for details or stock options.</p></div><div class="market-section-actions"><button class="primary-action" type="button" data-foodshow-products>+ Add products</button><button class="edit-card" type="button" data-market-print-products>Print product list</button></div></div>
    <p class="foodshow-save-status" role="status" data-foodshow-save-status></p>
    <div class="foodshow-table-scroll" tabindex="0" role="region" aria-label="Products and presentation plans"><table class="foodshow-table"><colgroup><col class="show-col-product"/><col class="show-col-prep"/><col class="show-col-recipe"/><col class="show-col-equipment"/><col class="show-col-notes"/><col class="show-col-status"/><col class="show-col-remove"/></colgroup><thead><tr><th scope="col">Product</th><th scope="col">Preparation</th><th scope="col">Recipe link / name</th><th scope="col">Equipment needed</th><th scope="col">Notes</th><th scope="col">Status</th><th scope="col"><span class="foodshow-sr-only">Remove</span></th></tr></thead>
    ${groups.map(group => `<tbody class="foodshow-vendor"><tr class="foodshow-vendor-row"><th colspan="7" scope="rowgroup">${escapeHtml(group.vendor)} <span>${group.products.length} product${group.products.length === 1 ? '' : 's'}</span></th></tr>${group.products.map(product => renderFoodshowProductRow(visit, product)).join('')}</tbody>`).join('') || '<tbody><tr><td colspan="7" class="foodshow-empty">Add products to start your vendor lineup.</td></tr></tbody>'}</table></div></section>
    <section class="foodshow-conversations"><div class="foodshow-section-heading"><div><h3>Conversations &amp; product interests</h3></div><button class="primary-action" type="button" data-foodshow-new-conversation>+ Add conversation</button></div><div class="foodshow-conversation-grid">${visit.conversations.map(resolveFoodshowPerson).map(item => `<article class="foodshow-conversation"><h4>${escapeHtml(item.name)}</h4><p>${escapeHtml([item.organization, item.role, item.contact].filter(Boolean).join(' · '))}</p>${item.operatorId ? `<p><strong>Operator:</strong> ${escapeHtml(addressBook.find(entry => entry.id === item.operatorId)?.operation || "Unavailable operator")}</p>` : ""}<p class="foodshow-prose">${escapeHtml(item.notes)}</p><div class="foodshow-interests">${item.interests.map(product => `<span>${escapeHtml(product.vendor)} · ${escapeHtml(product.description)}</span>`).join('') || '<small>No products of interest selected yet.</small>'}</div>${item.followUp ? `<p class="foodshow-prose"><strong>Follow-up:</strong> ${escapeHtml(item.followUp)}</p>` : ''}<div class="market-section-actions"><button class="primary-action" type="button" data-foodshow-lead="${escapeAttribute(item.id)}">${cards.some(card => !card.deletedAt && card.sourceFoodshowConversationId === item.id && card.sourceMarketVisitId === visit.id) ? "Open lead" : "Create lead"}</button><button class="edit-card" type="button" data-foodshow-conversation="${escapeAttribute(item.id)}">Edit conversation</button><button class="edit-card" type="button" data-foodshow-delete="${escapeAttribute(item.id)}">Delete</button></div></article>`).join('') || '<div class="foodshow-empty">No conversations yet.</div>'}</div></section>
    <details class="compact-visit-extra"><summary>General event notes${visit.notes ? ' · Notes added' : ''}</summary>${renderMarketNotesSection(visit)}</details>
    <details class="compact-visit-extra"><summary>Organizations &amp; leads (${visit.operatorLinks.length})</summary><form class="event-library-picker" data-event-organization-form><label>Organization<input name="organization" required /></label><button class="small-action" type="submit">Add organization / lead</button></form>${getMarketVisitOperators(visit).map(operator => renderMarketOperator(visit, operator)).join('')}</details>
    </div>`;
  panel.querySelector("[data-table-planner]").onclick = () => openEventTablePlanner(visit.id);
  bindMarketDetailActions(panel, visit);
  bindMarketEventActions(panel, visit);
  bindFoodshowVendors(panel, visit.id);
  panel.querySelector('[data-foodshow-products]').onclick = () => openVisitProductsDialog(visit.id);
  panel.querySelector('[data-foodshow-details]').onclick = () => openFoodshowDetails(visit.id);
  panel.querySelector('[data-foodshow-new-conversation]').onclick = () => openFoodshowConversation(visit.id);
  panel.querySelectorAll('[data-foodshow-field]').forEach(input => {
    let timer;
    const save = () => {
      clearTimeout(timer);
      const current = marketVisits.find(item => item.id === visit.id);
      if (!current) return;
      const productId = input.closest('[data-foodshow-product]').dataset.foodshowProduct;
      const field = input.dataset.foodshowField;
      const value = input.type === 'checkbox' ? input.checked : input.value;
      const previous = getMarketProductNote(current, productId)[field] ?? (input.type === 'checkbox' ? false : '');
      if (previous === value) return;
      current.productNotes = withMarketProductNote(current, productId, { [field]: value });
      current.updatedAt = new Date().toISOString();
      stampSharedRecord(current, 'Updated');
      persistMarketVisits();
      panel.querySelector('[data-foodshow-save-status]').textContent = 'Saved';
      if (field === 'recipe') updateFoodshowRecipeLink(input);
    };
    input.addEventListener('input', () => {
      panel.querySelector('[data-foodshow-save-status]').textContent = 'Saving…';
      clearTimeout(timer); timer = setTimeout(save, 400);
    });
    input.addEventListener('change', save);
    input.addEventListener('blur', () => {
      save();
      setTimeout(() => { if (!isFoodshowFieldEditing()) refreshCloudSectionsIfChanged(); }, 1000);
    });
  });
  panel.querySelectorAll('[data-foodshow-lead]').forEach(button => button.onclick = () => openFoodshowLead(visit.id, button.dataset.foodshowLead));
  panel.querySelectorAll('[data-foodshow-conversation]').forEach(button => button.onclick = () => openFoodshowConversation(visit.id, button.dataset.foodshowConversation));
  panel.querySelectorAll('[data-foodshow-delete]').forEach(button => button.onclick = () => {
    if (!confirm('Delete this conversation and its product interests?')) return;
    const current = marketVisits.find(item => item.id === visit.id);
    updateMarketVisit(visit.id, { conversations: current.conversations.filter(item => item.id !== button.dataset.foodshowDelete) });
  });
}
function foodshowInput(name, label, value = '', textarea = false, required = false) {
  return `<label><span>${label}</span>${textarea ? `<textarea rows="4" name="${name}">${escapeHtml(value)}</textarea>` : `<input name="${name}" value="${escapeAttribute(value)}" ${required ? 'required' : ''} />`}</label>`;
}
function foodshowForm(title, fields, save) {
  const dialog = createVisitDialog(title);
  dialog.querySelector('[data-visit-entry-body]').innerHTML = `<form class="foodshow-form">${fields}<div class="form-actions"><button class="ghost-action" type="button" data-cancel>Cancel</button><button class="primary-action" type="submit">Save</button></div></form>`;
  dialog.querySelector('[data-cancel]').onclick = () => dialog.close();
  dialog.querySelector('form').onsubmit = event => { event.preventDefault(); if (save(new FormData(event.currentTarget)) !== false) dialog.close(); };
  dialog.showModal();
  return dialog;
}
function openFoodshowDetails(visitId) {
  const visit = marketVisits.find(item => item.id === visitId);
  foodshowForm('Format & audience', `<label><span>Event format</span><select name="format">${['Foodshow', 'Vendor showcase', 'Distributor GSM', 'Other'].map(value => `<option ${value === visit.foodshowFormat ? 'selected' : ''}>${value}</option>`).join('')}</select></label>${foodshowInput('audience', 'Who are we showing to?', visit.foodshowAudience)}`, data => updateMarketVisit(visitId, { foodshowFormat: data.get('format'), foodshowAudience: data.get('audience').trim() }));
}
function openFoodshowConversation(visitId, conversationId = '') {
  const visit = marketVisits.find(item => item.id === visitId);
  const item = resolveFoodshowPerson(visit.conversations.find(entry => entry.id === conversationId) || normalizeFoodshowConversation({}));
  const directory = foodshowContactChoices();
  let selectedContact = directory.find(choice => (item.contactId && choice.contactId === item.contactId) || (item.contactOperatorId && choice.contactOperatorId === item.contactOperatorId && choice.contactSlot === item.contactSlot));
  const products = getMarketVisitProducts(visit);
  const choices = [...products, ...item.interests.filter(product => !products.some(current => current.id === product.id))];
  const dialog = foodshowForm(conversationId ? 'Edit conversation' : 'New conversation', `<label><span>Existing contact / sales rep</span><input type="search" data-foodshow-contact-search placeholder="Search name, company, or role" /></label><label><span>Contact</span><select data-foodshow-contact-picker><option value="">New / unlinked contact</option>${directory.map((choice,index) => `<option value="${index}" ${choice === selectedContact ? 'selected' : ''}>${escapeHtml([choice.person.name, choice.person.organization, choice.person.role].filter(Boolean).join(' · '))}</option>`).join('')}</select></label><label><span>Operator / account</span><select name="operatorId"><option value="">No operator selected</option>${getMarketOperatorOptions().map(entry => `<option value="${escapeAttribute(entry.id)}" ${entry.id === item.operatorId ? 'selected' : ''}>${escapeHtml(entry.operation)}</option>`).join('')}</select></label><p>Contact details save to the shared directory. Conversation notes stay with this event.</p><div class="field-grid">${foodshowInput('name', 'Person’s name', item.name, false, true)}${foodshowInput('organization', 'Company / organization', item.organization)}${foodshowInput('role', 'Role (sales rep, chef, customer…)', item.role)}${foodshowInput('contact', 'Email / phone', item.contact)}</div>${foodshowInput('notes', 'Conversation notes', item.notes, true)}<fieldset class="foodshow-interest-picker"><legend>Products they’re interested in</legend>${groupVisitProducts(choices).map(group => `<h4>${escapeHtml(group.vendor)}</h4>${group.products.map(product => `<label><input type="checkbox" name="interest" value="${escapeAttribute(product.id)}" ${item.interests.some(selected => selected.id === product.id) ? 'checked' : ''} /><span>${escapeHtml(product.description)}${products.some(current => current.id === product.id) ? '' : ' (removed from lineup)'}</span></label>`).join('')}`).join('') || '<p>Add products to the show to select interests. You can save this conversation now.</p>'}</fieldset>${foodshowInput('followUp', 'Follow-up / next steps', item.followUp, true)}`, data => {
    if (!data.get('name').trim()) return false;
    const selected = new Set(data.getAll('interest'));
    const contactLink = saveFoodshowContact(selectedContact, Object.fromEntries(data));
    const next = normalizeFoodshowConversation({ ...item, ...Object.fromEntries(data), ...contactLink, name: data.get('name').trim(), interests: choices.filter(product => selected.has(product.id)) });
    const current = marketVisits.find(entry => entry.id === visitId);
    updateMarketVisit(visitId, { conversations: conversationId ? current.conversations.map(entry => entry.id === conversationId ? next : entry) : [...current.conversations, next] });
  });
  const picker = dialog.querySelector('[data-foodshow-contact-picker]');
  dialog.querySelector('[data-foodshow-contact-search]').oninput = event => {
    const query = event.target.value.toLowerCase();
    [...picker.options].forEach(option => { option.hidden = option.value !== '' && !option.textContent.toLowerCase().includes(query); });
  };
  picker.onchange = () => {
    selectedContact = picker.value === '' ? null : directory[Number(picker.value)];
    if (!selectedContact) return;
    for (const key of ['name','organization','role','contact']) dialog.querySelector('[name="'+key+'"]').value = selectedContact.person[key] || '';
    if (selectedContact.contactOperatorId) dialog.querySelector('[name=operatorId]').value = selectedContact.contactOperatorId;
  };
  const operatorField = dialog.querySelector('[name=operatorId]');
  operatorField.onchange = event => {
    const operator = addressBook.find(entry => entry.id === event.target.value);
    if (operator && !dialog.querySelector('[name=organization]').value) dialog.querySelector('[name=organization]').value = operator.operation;
  };
  window.foodBrokerLastVisit.afterField(operatorField, () => ({ account: { id: operatorField.value,
    name: operatorField.value ? getOperatorName(operatorField.value) : "" }, chosen: Boolean(operatorField.value),
    context: { visitId, date: visit.startDate } }), [picker]);
}
function renderFoodshowConversationPrint(visit) {
  return `<h2>Conversations &amp; product interests</h2>${visit.conversations.map(resolveFoodshowPerson).map(item => `<h3>${escapeHtml(item.name)}</h3><p>${escapeHtml([item.organization, item.role, item.contact].filter(Boolean).join(' · '))}</p><p>${escapeHtml(item.notes)}</p><ul>${item.interests.map(product => `<li>${escapeHtml(product.vendor)} · ${escapeHtml(product.description)}</li>`).join('')}</ul>${item.followUp ? `<p>Follow-up: ${escapeHtml(item.followUp)}</p>` : ''}`).join('') || '<p>No conversations recorded.</p>'}`;
}

function foodshowRecipeUrl(value) {
  try { const url = new URL(value); return ['https:', 'http:'].includes(url.protocol) ? url.href : ''; } catch { return ''; }
}
function updateFoodshowRecipeLink(input) {
  const link = input.parentElement.querySelector('[data-foodshow-recipe-link]');
  const url = foodshowRecipeUrl(input.value);
  link.hidden = !url;
  if (url) link.href = url; else link.removeAttribute('href');
}
function renderFoodshowProductRow(visit, product) {
  const prep = getMarketProductNote(visit, product);
  const label = title => escapeAttribute(title + ' for ' + product.description);
  const text = (key, title, placeholder) => `<textarea rows="2" data-foodshow-field="${key}" aria-label="${label(title)}" placeholder="${placeholder}">${escapeHtml(prep[key] || '')}</textarea>`;
  const choices = ['', 'Heat & serve', 'Thaw & serve', 'Fry', 'Bake', 'Stove top', 'Grill', 'Steam', 'Microwave', 'Air fry', 'Recipe / prepared dish', 'Ready to sample', 'Display only', 'Other'];
  if (prep.preparation && !choices.includes(prep.preparation)) choices.push(prep.preparation);
  const url = foodshowRecipeUrl(prep.recipe);
  const editable = eventProducts.some(item => item.id === product.id && !isEventProductLocked(item));
  return `<tr data-foodshow-product="${escapeAttribute(product.id)}"><th scope="row"><button class="event-product-name-button" type="button" data-product-stock-options="${escapeAttribute(product.id)}" data-visit-id="${escapeAttribute(visit.id)}">${escapeHtml(product.description)}</button><div class="event-product-table-actions"><span class="event-product-state${editable ? '' : ' is-stocked'}">${editable ? 'New' : 'Stocked · Locked'}</span>${editable ? `<button class="event-product-edit-button" type="button" data-edit-event-product-button="${escapeAttribute(product.id)}" data-visit-id="${escapeAttribute(visit.id)}" aria-label="Edit ${escapeAttribute(product.description)}">Edit</button>` : ''}</div><small>${escapeHtml([product.packaging, product.storage, formatVisitProductCodes(product)].filter(Boolean).join(' · '))}</small></th><td><select data-foodshow-field="preparation" aria-label="${label('Preparation')}">${choices.map(value => `<option value="${escapeAttribute(value)}" ${value === (prep.preparation || '') ? 'selected' : ''}>${escapeHtml(value || 'Choose…')}</option>`).join('')}</select></td><td><input data-foodshow-field="recipe" aria-label="${label('Recipe link or name')}" value="${escapeAttribute(prep.recipe || '')}" placeholder="Paste link or recipe name" /><a data-foodshow-recipe-link ${url ? `href="${escapeAttribute(url)}"` : 'hidden'} target="_blank" rel="noopener noreferrer">Open recipe ↗</a></td><td>${text('equipment', 'Equipment needed', 'Heat lamp, tongs…')}</td><td>${text('note', 'Notes', 'Serving / presentation notes…')}</td><td class="foodshow-status-cell">${[['onHand','On hand'],['ordered','Ordered']].map(([key,title]) => `<label><input type="checkbox" data-foodshow-field="${key}" aria-label="${label(title)}" ${prep[key] === true ? 'checked' : ''} /><span>${title}</span></label>`).join('')}</td><td><button class="remove-product" type="button" ${eventProducts.some(item => item.id === product.id) ? 'data-remove-event-product' : 'data-remove-market-product'}="${escapeAttribute(product.id)}" aria-label="Remove ${escapeAttribute(product.description)}">Remove</button></td></tr>`;
}

function foodshowContactChoices() {
  const choices = [];
  const keys = new Set();
  const add = choice => {
    const key = kitchenPersonKey(choice.person);
    if (!choice.person.name || keys.has(key)) return;
    keys.add(key); choices.push(choice);
  };
  getMarketOperatorOptions().forEach(operator => {
    [['primaryContact',operator.primaryContact],['secondaryContact',operator.secondaryContact],...(operator.contacts || []).map(person => ['contact:'+person.id,person])].forEach(([slot,person]) => {
      if (person?.name) add({contactOperatorId:operator.id,contactSlot:slot,person:{...person,organization:operator.operation,contact:[person.email,person.phone].filter(Boolean).join(' · '),category:'Operator / Restaurant'}});
    });
  });
  peopleContacts.filter(person => !person.archivedAt).forEach(person => add({contactId:person.id,person}));
  getPeopleDirectory().forEach(person => add({person}));
  return choices.sort((a,b)=>a.person.name.localeCompare(b.person.name));
}
function foodshowOperatorContact(operator, slot) {
  if (!operator) return null;
  return ['primaryContact','secondaryContact'].includes(slot) ? operator[slot] : (operator.contacts || []).find(person => 'contact:'+person.id === slot);
}
function resolveFoodshowPerson(item) {
  const operator = addressBook.find(entry => entry.id === item.contactOperatorId && !entry.archivedAt);
  const person = foodshowOperatorContact(operator,item.contactSlot);
  if (person) return {...item,name:person.name,organization:operator.operation,role:person.role,contact:[person.email,person.phone].filter(Boolean).join(' · ')};
  const shared = peopleContacts.find(person => person.id === item.contactId && !person.archivedAt);
  return shared ? {...item,name:shared.name,organization:shared.organization,role:shared.role,contact:shared.contact,category:shared.category} : item;
}
function saveFoodshowContact(choice, values) {
  const person = {name:values.name.trim(),organization:values.organization.trim(),role:values.role.trim(),contact:values.contact.trim(),category:choice?.person.category || 'Other'};
  const communication = contactCommunicationFields(person);
  const operator = addressBook.find(entry => entry.id === choice?.contactOperatorId);
  const target = foodshowOperatorContact(operator,choice?.contactSlot);
  if (target) {
    // Operator names are managed in the operator directory, separately from the person.
    Object.assign(target,{name:person.name,role:person.role,email:communication.email,phone:communication.phone});
    operator.updatedAt = new Date().toISOString(); persistAddressBook();
    return {contactId:'',contactOperatorId:operator.id,contactSlot:choice.contactSlot,category:'Operator / Restaurant',organization:operator.operation};
  }
  const existing = peopleContacts.find(item => item.id === choice?.contactId) || peopleContacts.find(item => !item.archivedAt && kitchenPersonKey(item) === kitchenPersonKey(person));
  const next = normalizePeopleContact({...existing,...person,...communication,id:existing?.id || crypto.randomUUID(),updatedAt:new Date().toISOString()});
  peopleContacts = existing ? peopleContacts.map(item => item.id === existing.id ? next : item) : [...peopleContacts,next];
  persistPeopleContacts();
  return {contactId:next.id,contactOperatorId:'',contactSlot:'',category:next.category};
}
function openFoodshowLead(visitId, conversationId) {
  const visit = marketVisits.find(item => item.id === visitId);
  const item = visit && visit.conversations.find(item => item.id === conversationId);
  if (!item) return;
  const existing = cards.find(card => !card.deletedAt && card.sourceMarketVisitId === visitId && card.sourceFoodshowConversationId === conversationId);
  if (existing) { showLeadsWorkflow(); openForm(existing); return; }
  const person = resolveFoodshowPerson(item);
  const operator = addressBook.find(entry => entry.id === item.operatorId);
  const suggestedDistributor = /quality[\s-]*sales/i.test(person.organization) ? 'Quality Sales' : /sysco/i.test(person.organization) ? 'Sysco' : /linford/i.test(person.organization) ? 'Linford' : window.foodBrokerWorkspace?.getDefaultDistributor?.() || 'US Foods';
  foodshowForm('Create lead', `<label><span>Distributor</span><select name="distributor">${['US Foods', 'Sysco', 'Linford', 'Quality Sales'].map(distributor => `<option${distributor === suggestedDistributor ? ' selected' : ''}>${distributor}</option>`).join('')}</select></label>${foodshowInput('account','Operator / account',operator?.operation || person.organization || person.name,false,true)}<p>${item.interests.length} selected products · Conversation notes and follow-up included.</p>`, data => {
    const duplicate = cards.find(card => !card.deletedAt && card.sourceMarketVisitId === visitId && card.sourceFoodshowConversationId === conversationId);
    if (duplicate) { showLeadsWorkflow(); openForm(duplicate); return; }
    const distributor = data.get('distributor');
    const account = data.get('account').trim(); if (!account) return false;
    const currentProducts = getMarketVisitProducts(visit);
    const lead = normalizeCard({id:crypto.randomUUID(),account,accountNumber:distributor !== 'Quality Sales' && operator?.operation === account ? operator.accountNumber : '',syscoAccountNumber:distributor !== 'Quality Sales' && operator?.operation === account ? operator.syscoAccountNumber : '',distributor,
      note:[`From Foodshow: ${visit.name}`,[person.name,person.organization,person.role,person.contact].filter(Boolean).join(' · '),item.notes,item.followUp && `Follow-up: ${item.followUp}`].filter(Boolean).join('\n\n'),
      sourceMarketVisitId:visit.id,sourceFoodshowConversationId:item.id,sourceContactId:item.contactId,sourceOperatorId:item.operatorId,
      priority:'Medium',status:'New Lead',source:'Market Visit',due:'',
      salesRep: distributor === 'US Foods' && isSalesRepFor(person, 'usfoods') ? person.name : distributor === 'Quality Sales' ? '' : matchingSalesReps(operator?.usfSalesRep, 'usfoods'),
      syscoSalesRep: distributor === 'Sysco' && isSalesRepFor(person, 'sysco') ? person.name : distributor === 'Quality Sales' ? '' : matchingSalesReps(operator?.syscoSalesRep, 'sysco'),
      products:item.interests.map(snapshot => {const product = currentProducts.find(product => product.id === snapshot.id) || snapshot;const number = getMarketOperatorProductNumber(product, distributor);return {id:crypto.randomUUID(),apn:distributor === 'Quality Sales' ? '' : number,distributorNumber:distributor === 'Quality Sales' ? number : '',description:product.description,vendor:product.vendor};}),
      attachments:[],vendorReports:{},createdAt:new Date().toISOString(),archivedAt:'',deletedAt:''});
    const previous = cards;cards=[lead,...cards];if(!persist()){cards=previous;return false;}
    showLeadsWorkflow();openForm(lead);
  });
}

function isFoodshowFieldEditing() {
  const field = document.activeElement;
  const workspace = field?.closest?.('[data-foodshow-visit]');
  return Boolean(field?.matches?.('[data-foodshow-field]') && workspace?.dataset.foodshowVisit === activeMarketDetailId && activeMarketType === 'foodshow' && activeMarketView === 'list');
}
function captureFoodshowScroll() {
  const workspace = document.querySelector('[data-foodshow-visit]');
  if (!workspace || workspace.dataset.foodshowVisit !== activeMarketDetailId) return null;
  const table = workspace.querySelector('.foodshow-table-scroll');
  const ancestors = [];
  for (let element = workspace.parentElement; element; element = element.parentElement) {
    if (element.scrollHeight > element.clientHeight || element.scrollWidth > element.clientWidth) ancestors.push({element,top:element.scrollTop,left:element.scrollLeft});
  }
  return {visitId:activeMarketDetailId,top:table.scrollTop,left:table.scrollLeft,ancestors};
}
function restoreFoodshowScroll(saved) {
  const workspace = document.querySelector('[data-foodshow-visit]');
  if (!saved || workspace?.dataset.foodshowVisit !== saved.visitId) return;
  const table = workspace.querySelector('.foodshow-table-scroll');
  table.scrollTop=saved.top; table.scrollLeft=saved.left;
  saved.ancestors.forEach(({element,top,left}) => { if (element.isConnected) { element.scrollTop=top; element.scrollLeft=left; } });
}

