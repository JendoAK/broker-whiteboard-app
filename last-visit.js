/* Read-only account history from the current workspace's visits, leads and sample trackers. */
(function () {
  "use strict";
  const nameKey = value => normalizeOperatorKey(value).replace(/[‘’]/g, "'");
  const canceled = status => status === "Canceled" || status === "Cancelled";
  const completed = status => status === "Completed" || status === "Follow Up Needed";
  const noteText = value => String(value ?? "").trim();
  const hasFeedback = link => Boolean(noteText(link.notes) || Object.values(link.productNotes || {}).some(item => noteText(item?.note)));
  const validDay = date => /^\d{4}-\d{2}-\d{2}$/.test(date || "") && toDateKey(parseLocalDate(date)) === date;
  let directory;

  function accountDirectory() {
    if (directory?.entries === addressBook && directory.entryCount === addressBook.length &&
        directory.visits === marketVisits && directory.visitCount === marketVisits.length) return directory;
    const byId = new Map(addressBook.map(entry => [entry.id, entry]));
    const byName = new Map();
    function add(name, id) {
      const key = nameKey(name);
      if (!key || !id) return;
      if (!byName.has(key)) byName.set(key, new Set());
      byName.get(key).add(id);
    }
    for (const entry of addressBook) add(entry.operation, entry.id);
    for (const visit of marketVisits) {
      for (const person of visit.operatorLinks || []) add(person.operatorName, person.operatorId);
      for (const call of visit.calls || []) if (call.kind !== "appointment") add(call.operatorName, call.operatorId);
      for (const item of visit.conversations || []) {
        // The contact's employer can differ from the operator they discussed.
        if (!item.operatorId || item.operatorId === item.contactOperatorId) add(item.organization, item.contactOperatorId);
      }
    }
    directory = { entries: addressBook, entryCount: addressBook.length, visits: marketVisits, visitCount: marketVisits.length, byId, byName };
    return directory;
  }

  function accountMatch(account) {
    const { byId, byName } = accountDirectory();
    const key = nameKey(account.name);
    const ids = byName.get(key);
    let id = account.id || "";
    if (!id && ids?.size === 1) id = [...ids][0];
    function numberedId(candidates, record) {
      const numbered = [...candidates].filter(candidate => {
        const entry = byId.get(candidate);
        return entry && ((record.accountNumber && record.accountNumber === entry.accountNumber) ||
          (record.syscoAccountNumber && record.syscoAccountNumber === entry.syscoAccountNumber)) &&
          !["accountNumber", "syscoAccountNumber"].some(field => record[field] && entry[field] && record[field] !== entry[field]);
      });
      return numbered.length === 1 ? numbered[0] : "";
    }
    if (!id && ids?.size > 1) id = numberedId(ids, account);
    function matchesName(name) {
      const normalized = nameKey(name);
      if (!normalized) return false;
      const owners = byName.get(normalized);
      if (owners?.size) return owners.size === 1 && owners.has(id);
      return normalized === key;
    }
    return {
      known: Boolean(ids?.size || id), ambiguous: !id && ids?.size > 1,
      matches: (otherId, name) => otherId ? Boolean(id && id === otherId) : matchesName(name),
      matchesLead(lead) {
        if (lead.sourceOperatorId) return id === lead.sourceOperatorId;
        const candidates = byName.get(nameKey(lead.account));
        if (candidates?.size > 1) return Boolean(id && id === numberedId(candidates, lead));
        return matchesName(lead.account);
      },
      recipient(value) {
        if (matchesName(value)) return true;
        const text = String(value || "");
        const split = text.lastIndexOf(" · ");
        return split > 0 && !byName.has(nameKey(text)) && matchesName(text.slice(0, split));
      }
    };
  }

  function lastEncounter(account, context, now) {
    const today = toDateKey(now);
    const nowTime = String(now.getHours()).padStart(2, "0") + ":" + String(now.getMinutes()).padStart(2, "0");
    const cutoff = context.date ? context.date + "T" + (marketCallTimeInput(context.time) || "00:00") : "";
    let best = null;
    function consider(visit, date, time, id, links, call, conversations, generalNote) {
      if (!validDay(date)) return;
      const clock = marketCallTimeInput(time);
      const stamp = date + "T" + (clock || "00:00");
      if (stamp > today + "T" + nowTime || (cutoff && (stamp >= cutoff || (date === context.date && !clock)))) return;
      if (best && (stamp < best.stamp || (stamp === best.stamp && id <= best.id))) return;
      best = { visit, date, stamp, id, links, call, conversations, generalNote };
    }
    for (const visit of marketVisits) {
      if (visit.id === context.visitId || visit.deletedAt || canceled(visit.status)) continue;
      const operators = visit.operatorLinks || [];
      const allCalls = (visit.calls || []).filter(call => call.kind !== "appointment");
      const links = operators.filter(link => account.matches(link.operatorId, link.operatorName));
      const calls = allCalls.filter(call => account.matches(call.operatorId, call.operatorName));
      const conversations = (visit.conversations || []).filter(item =>
        account.matches(item.operatorId || item.contactOperatorId, item.organization));
      if (!links.length && !calls.length && !conversations.length) continue;
      const singleAccount = !isMarketEvent(visit) && operators.length === links.length && allCalls.length === calls.length;
      const generalNote = singleAccount ? noteText(visit.notes) : "";
      const feedback = links.some(hasFeedback);
      for (const call of calls) {
        if (canceled(call.status)) continue;
        if (!completed(call.status) && !completed(visit.status) && !noteText(call.notes) && !feedback && !generalNote) continue;
        consider(visit, call.date || visit.startDate, call.startTime, visit.id + "/" + call.id, links, call, [], generalNote);
      }
      // A canceled or future call cannot reappear using the visit's earlier start date.
      if (conversations.length || (!calls.length && links.length && (completed(visit.status) || feedback || generalNote))) {
        consider(visit, visit.endDate || visit.startDate, visit.endTime, visit.id, links, null, conversations, generalNote);
      }
    }
    return best;
  }

  function encounterDetails(encounter) {
    const { visit, call, links, conversations } = encounter;
    const notes = new Set();
    for (const text of [call?.notes, ...links.map(link => link.notes), ...conversations.flatMap(item => [item.notes, item.followUp])]) {
      if (noteText(text)) notes.add(noteText(text));
    }
    if (!notes.size && encounter.generalNote) notes.add(encounter.generalNote);
    // The operator checklist can narrow the whole lineup originally copied onto a call.
    const selected = new Set(links.length ? links.flatMap(link => link.productIds || []) : call?.productIds || []);
    const feedbackIds = links.flatMap(link => Object.keys(link.productNotes || {}).filter(id => noteText(link.productNotes[id]?.note)));
    feedbackIds.forEach(id => selected.add(id));
    const products = [], seen = new Set();
    const lineup = getMarketVisitProducts(visit);
    function include(product, aliases, feedback) {
      products.push({ name: product.description || "Product no longer in catalog", pack: product.packaging || "", feedback });
      for (const id of aliases) seen.add(id);
    }
    for (const product of lineup) {
      const aliases = marketProductAliases(product);
      if (!aliases.some(id => selected.has(id))) continue;
      const feedback = [...new Set(links.map(link => getMarketProductNote(link, product).note).filter(Boolean))].join("\n");
      include(product, aliases, feedback);
    }
    for (const item of conversations) {
      for (const product of item.interests || []) {
        const key = product.id || [product.vendor, product.description].join("|");
        if (!seen.has(key)) include(product, [key], "");
      }
    }
    for (const id of selected) {
      if (seen.has(id)) continue;
      const product = stockProducts.find(row => row.id === id) || eventProducts.find(row => row.id === id) || {};
      const feedback = [...new Set(links.map(link => link.productNotes?.[id]?.note).filter(Boolean))].join("\n");
      include(product, [id], feedback);
    }
    return { title: getMarketVisitDisplayName(visit), date: encounter.date, notes: [...notes], products };
  }

  function lookup(target, context = {}, now = new Date()) {
    const account = accountMatch(target);
    if (account.ambiguous) return { ambiguous: true, known: true, last: null, orders: [] };
    const encounter = lastEncounter(account, context, now);
    const linked = new Set();
    let known = account.known;
    for (const lead of cards) {
      if (lead.deletedAt || !account.matchesLead(lead)) continue;
      known = true;
      for (const id of window.foodBrokerDay.model.links(lead)) linked.add(id);
    }
    // In the tracker, Received precedes delivery to the account.
    const orders = getUnifiedSampleOrders().filter(order =>
      !order.deletedAt && !order.archivedAt && !canceled(order.status) &&
      !window.foodBrokerDay.model.delivered(order.status) && (linked.has(order.id) || account.recipient(order.requestedFor))
    ).sort((a, b) => String(a.expected || "9999").localeCompare(String(b.expected || "9999")) ||
      String(a.product || "").localeCompare(String(b.product || "")));
    return { known: Boolean(known || encounter || orders.length), last: encounter && encounterDetails(encounter), orders };
  }

  if (typeof module === "object" && module.exports) { module.exports = { lookup }; return; }

  const dates = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" });
  const dateLabel = date => dates.format(parseLocalDate(date));
  function markup(result) {
    if (result.ambiguous) return "<p>More than one operator uses this name. Open the operator’s directory record to see their visit history.</p>";
    const { last, orders } = result;
    let html = last ? "<p class=\"last-visit-date\"><strong>" + escapeHtml(dateLabel(last.date)) + "</strong> · " + escapeHtml(last.title) + "</p>" : "<p>No previous visit recorded for this account.</p>";
    if (last) {
      html += "<h4>Visit note</h4><p class=\"last-visit-text\">" + escapeHtml(last.notes.join("\n\n") || "No note recorded.") + "</p>";
      html += "<h4>Products shown</h4>" + (last.products.length ? "<ul>" + last.products.map(item =>
        "<li><strong>" + escapeHtml(item.name) + "</strong>" + (item.pack ? " · " + escapeHtml(item.pack) : "") +
        (item.feedback ? "<div class=\"last-visit-text\">" + escapeHtml(item.feedback) + "</div>" : "") + "</li>").join("") + "</ul>" : "<p>No products recorded.</p>");
    }
    html += "<h4>Outstanding sample requests</h4>" + (orders.length ? "<ul>" + orders.map(order => {
      const details = [order._dotId || order.isDot ? "DOT" : "", order.status,
        order.status !== "Received" && validDay(order.expected) && "Expected " + dateLabel(order.expected)].filter(Boolean);
      return "<li><strong class=\"last-visit-text\">" + escapeHtml(order.product || "Sample") + "</strong> · " + escapeHtml(details.join(" · ")) + "</li>";
    }).join("") + "</ul>" : "<p>No outstanding sample requests.</p>");
    return html;
  }

  const panels = new WeakMap();
  let leaving = false;
  let readyOwner = "";
  function bind(host, read, fields = []) {
    if (!host) return;
    panels.get(host)?.cancel();
    const controller = new AbortController();
    const userId = window.foodBrokerBaseAuth?.getCurrentUser()?.id;
    let timer, displayed = "", previousContent = "";
    function clear() { host.hidden = true; host.replaceChildren(); displayed = ""; previousContent = ""; }
    function refresh() {
      clearTimeout(timer);
      if (!host.isConnected) return;
      const { account, context, chosen } = read();
      const auth = window.foodBrokerBaseAuth;
      if (leaving || !userId || auth?.getCurrentUser()?.id !== userId || !["member", "admin", "super_user"].includes(auth?.getCurrentProfile()?.role) ||
          auth.isPasswordRecovery?.() || (!account.id && !nameKey(account.name))) { clear(); return; }
      if (readyOwner !== userId) {
        clear();
        if (chosen) { host.textContent = "Last visit will appear when your workspace finishes syncing."; host.hidden = false; }
        return;
      }
      const result = lookup(account, context);
      if (!chosen && !result.known) { clear(); return; }
      const key = [account.id || "", nameKey(account.name)].join("|");
      const content = markup(result);
      const details = host.querySelector("details");
      if (displayed === key && details) {
        const body = details.querySelector(".last-visit-body");
        if (previousContent !== content) body.innerHTML = content;
      } else {
        host.innerHTML = "<details class=\"last-visit-panel\" open><summary>Last visit</summary><div class=\"last-visit-body\">" + content + "</div></details>";
      }
      displayed = key;
      previousContent = content;
      host.hidden = false;
    }
    for (const field of fields.filter(Boolean)) {
      field.addEventListener("input", () => {
        if (field === fields[0]) clear();
        clearTimeout(timer);
        timer = setTimeout(refresh, 140);
      }, { signal: controller.signal });
      field.addEventListener("change", refresh, { signal: controller.signal });
    }
    panels.set(host, { refresh, clear, cancel() { clearTimeout(timer); controller.abort(); } });
    const card = host.closest(".market-operator-card");
    if (card) card.addEventListener("toggle", () => { if (card.open) refresh(); }, { signal: controller.signal });
    host.addEventListener("toggle", event => {
      if (event.target.matches(".last-visit-panel[open]")) refresh();
    }, { capture: true, signal: controller.signal });
    if (!card || card.open) refresh();
  }
  function afterField(field, read, otherFields = []) {
    const host = document.createElement("div");
    host.className = "wide";
    host.dataset.lastVisit = "";
    host.hidden = true;
    field.closest("label").after(host);
    bind(host, read, [field, ...otherFields]);
  }
  function bindOperators(panel, visit) {
    for (const host of panel.querySelectorAll("[data-last-visit-operator]")) {
      bind(host, () => ({ account: { id: host.dataset.lastVisitOperator, name: host.dataset.operatorName },
        context: { visitId: visit.id, date: visit.startDate }, chosen: true }));
    }
    const organization = panel.querySelector("[data-event-organization-form] input[name=organization]");
    if (organization) afterField(organization, () => ({ account: { name: organization.value },
      context: { visitId: visit.id, date: visit.startDate } }));
  }
  function refreshOpen() {
    for (const host of document.querySelectorAll("[data-last-visit]")) {
      if (host.closest("dialog:not([open]), .market-operator-card:not([open]), [hidden]:not([data-last-visit])")) continue;
      panels.get(host)?.refresh();
    }
  }
  window.addEventListener("foodbrokerbase:workspace-leaving", () => {
    leaving = true;
    readyOwner = "";
    directory = null;
    for (const host of document.querySelectorAll("[data-last-visit]")) { panels.get(host)?.cancel(); panels.get(host)?.clear(); }
  });
  function workspaceReady(id) {
    if (leaving || id !== window.foodBrokerBaseAuth?.getCurrentUser()?.id) return;
    readyOwner = id;
    // Keep account-panel rendering outside the cloud download's completion path.
    requestAnimationFrame(refreshOpen);
  }
  window.foodBrokerLastVisit = { bind, afterField, bindOperators, workspaceReady };
})();
