/* Personal presentation defaults. Account access remains enforced by Supabase. */
(function () {
  "use strict";
  const recordType = "workspace-preferences";
  const recordKey = "distributor-workspace";
  const modes = new Set(["usFoods", "sysco", "qualitySales", "mixed"]);
  const cache = new Map();
  let activeId = null;
  // Until a choice is confirmed, keep every distributor on equal footing.
  const unconfigured = Object.freeze({ mode: "mixed", configured: false });
  let current = unconfigured;
  let ready = false;
  let checked = false;
  let generation = 0;
  let revision = 0;
  let loadNumber = 0;
  let noticeTimer;
  let noticeSignature = "";
  let saveChain = Promise.resolve();
  const auth = () => window.foodBrokerBaseAuth;
  const user = () => auth()?.getCurrentUser?.();
  const client = () => auth()?.client;
  const approved = () => !auth()?.isPasswordRecovery?.() && ["member", "admin", "super_user"].includes(auth()?.getCurrentProfile?.()?.role);
  const cacheKey = id => "foodbroker-workspace:" + id;
  const recordError = (error, operation) => window.foodBrokerSaveStatus?.recordError(error, { operation });

  function readCache(id) {
    if (!id) return unconfigured;
    if (cache.has(id)) return cache.get(id);
    let value = unconfigured;
    try {
      const stored = JSON.parse(localStorage.getItem(cacheKey(id)) || "null");
      if (modes.has(stored?.mode)) value = { mode: stored.mode, configured: true };
    } catch (error) { recordError(error, "Read workspace cache"); }
    cache.set(id, value);
    return value;
  }

  function storeCache(id, value) {
    cache.set(id, value);
    try {
      if (value.configured) localStorage.setItem(cacheKey(id), JSON.stringify({ version: 1, mode: value.mode }));
      else localStorage.removeItem(cacheKey(id));
    }
    catch (error) { recordError(error, "Cache workspace defaults"); }
  }

  function scheduleNotice() {
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => {
      syncIdentity();
      const signature = [activeId, current.mode, current.configured].join("|");
      if (signature === noticeSignature) return;
      noticeSignature = signature;
      window.dispatchEvent(new CustomEvent("foodbrokerbase:workspace", {
        detail: { userId: activeId || "", mode: current.mode, configured: current.configured }
      }));
    }, 0);
  }

  function syncIdentity() {
    const id = user()?.id || "";
    if (id !== activeId) {
      activeId = id;
      generation += 1;
      revision += 1;
      loadNumber += 1;
      checked = false;
      current = readCache(id);
      const dialog = document.querySelector("#workspacePreferencesDialog");
      dialog?.close();
      dialog?.remove();
      scheduleNotice();
    }
    return id;
  }

  function getMode() { syncIdentity(); return current.mode; }
  function hasPreference() { syncIdentity(); return current.configured; }
  function getDefaultDistributor() { return ({ usFoods: "US Foods", sysco: "Sysco", qualitySales: "Quality Sales", mixed: "" })[getMode()]; }
  function getStockList() { return ({ usFoods: "usFoods", sysco: "sysco", qualitySales: "qualitySales", mixed: "all" })[getMode()]; }
  function getNumberMode() { return ({ usFoods: "apn", sysco: "supc", qualitySales: "item", mixed: "both" })[getMode()]; }

  function isPreferredStock(product, mode = getMode()) {
    if (!product || product.isNewEventProduct || product.kind === "new") return false;
    const distributor = String(product.distributor || "").trim();
    if (mode === "mixed") return !/^not stocked$/i.test(distributor);
    if (mode === "qualitySales") return product.k12QualitySales || /^quality\s*sales$/i.test(distributor);
    if (mode === "sysco") return product.k12Sysco || /^sysco$/i.test(distributor);
    return product.k12Usf || /^us\s*foods\b/i.test(distributor);
  }

  function rankProduct(product) {
    const mode = getMode();
    const distributor = String(product?.distributor || "");
    const stocked = product?.isNewEventProduct !== true && product?.kind !== "new" && distributor !== "Not stocked" && Boolean(product?.canonicalStockId || product?.linkedStockId || distributor);
    if (mode === "mixed") return stocked ? 0 : 1;
    if (mode === "qualitySales") {
      const isPreferred = isPreferredStock(product, mode);
      const itemNumber = String(product?.distributorNumber || "").trim();
      const hasItemNumber = itemNumber && !/^(n\/?a|none|unknown|optional|tbd)$/i.test(itemNumber);
      return isPreferred && stocked ? (hasItemNumber ? 0 : 1) : stocked ? 2 : 3;
    }
    const isPreferred = isPreferredStock(product, mode);
    const value = String(product?.[mode === "sysco" ? "supc" : "apn"] || "").trim();
    const hasCode = value && !/^(n\/?a|none|unknown|optional|tbd)$/i.test(value);
    return isPreferred && stocked ? (hasCode ? 0 : 1) : stocked ? (hasCode ? 2 : 3) : 4;
  }

  async function refresh() {
    const id = syncIdentity();
    if (!id || !client() || !approved()) {
      document.querySelector("#workspacePreferencesDialog[open]")?.close();
      return getMode();
    }
    const accountGeneration = generation;
    const requestRevision = revision;
    const requestNumber = ++loadNumber;
    const stillCurrent = () => user()?.id === id && approved() && generation === accountGeneration &&
      revision === requestRevision && loadNumber === requestNumber;
    try {
      const { data, error } = await client().from("app_records").select("data")
        .eq("owner_id", id).eq("record_type", recordType).eq("record_key", recordKey).maybeSingle();
      if (error) throw error;
      if (!stillCurrent()) return getMode();
      checked = true;
      if (modes.has(data?.data?.mode)) {
        current = { mode: data.data.mode, configured: true };
        storeCache(id, current);
      } else if (current.configured) {
        current = unconfigured;
        storeCache(id, current);
      }
      scheduleNotice();
    } catch (error) {
      if (!stillCurrent()) return getMode();
      recordError(error, "Load workspace defaults");
    }
    syncSetup();
    return getMode();
  }

  function setMode(mode) {
    if (!modes.has(mode)) return Promise.reject(new Error("Choose US Foods, Sysco, Quality Sales, or mixed distributors."));
    const id = syncIdentity();
    if (!id || !client() || !approved()) return Promise.reject(new Error("Sign in to save your workspace."));
    const accountGeneration = generation;
    revision += 1;
    const request = saveChain.catch(() => {}).then(async () => {
      if (user()?.id !== id || generation !== accountGeneration || !approved()) throw new Error("The signed-in account changed. Open My workspace again.");
      const { error } = await client().from("app_records").upsert({
        owner_id: id, record_type: recordType, record_key: recordKey,
        created_by: id, updated_by: id, data: { version: 1, mode }
      }, { onConflict: "owner_id,record_type,record_key" });
      if (error) throw error;
      storeCache(id, { mode, configured: true });
      if (user()?.id === id && generation === accountGeneration && approved()) {
        revision += 1;
        checked = true;
        current = { mode, configured: true };
        scheduleNotice();
        syncSetup();
      }
      return mode;
    }).catch(error => {
      recordError(error, "Save workspace defaults");
      throw error;
    });
    saveChain = request.catch(() => {});
    return request;
  }

  function mountSettingsButton() {
    if (auth()?.hasAccountSettings) {
      document.querySelectorAll(".settings-panel [data-open-workspace]").forEach(button => button.remove());
      return;
    }
    const visible = Boolean(syncIdentity() && approved());
    document.querySelectorAll(".settings-panel").forEach(panel => {
      let button = panel.querySelector("[data-open-workspace]");
      if (!button) {
        button = document.createElement("button");
        button.type = "button";
        button.className = "ghost-action";
        button.dataset.openWorkspace = "";
        button.textContent = "My workspace";
        button.addEventListener("click", openDialog);
        panel.prepend(button);
      }
      button.hidden = !visible;
    });
  }

  // Only the full workspace loader signals readiness. No setup prompt during
  // sign-in, password recovery, role checks, or a switch to another account.
  function syncSetup() {
    if (!ready) return;
    const id = syncIdentity();
    const dialog = document.querySelector("#workspacePreferencesDialog[data-setup]");
    if (!id || !approved() || current.configured || current.temporary) {
      if (dialog?.open) dialog.close();
      return;
    }
    const kind = checked ? "required" : "offline";
    if (dialog?.open && dialog.dataset.setup === kind) return;
    openDialog(kind);
  }

  function openDialog(kind) {
    const id = syncIdentity();
    if (!id || !approved()) return;
    const setup = kind === "required" || kind === "offline";
    const offline = kind === "offline";
    const existing = document.querySelector("#workspacePreferencesDialog");
    if (existing?.open && (!setup || existing.dataset.setup === kind)) return existing;
    if (existing) { existing.close(); existing.remove(); }
    const dialog = document.createElement("dialog");
    dialog.id = "workspacePreferencesDialog";
    dialog.className = "note-dialog workspace-preferences-dialog";
    dialog.setAttribute("aria-labelledby", "workspacePreferencesTitle");
    dialog.setAttribute("aria-describedby", "workspacePreferencesHelp");
    if (setup) {
      dialog.dataset.setup = kind;
      dialog.addEventListener("cancel", event => event.preventDefault());
    }
    const choices = [
      ["usFoods", "US Foods", "US Foods stock and APNs first"],
      ["sysco", "Sysco", "Sysco stock and SUPCs first"],
      ["qualitySales", "Quality Sales", "Quality Sales stock and item numbers first"],
      ["mixed", "Mixed distributors", "All stock lists together, including Linford"]
    ];
    const intro = offline
      ? "We couldn’t check your saved workspace. Retry or choose one for now. Your saved settings won’t change."
      : "Pick the stock list you want to see first. You can change this later in Account settings.";
    dialog.innerHTML = `<form class="note-form" data-workspace-form>
      <header class="form-header">
        <h2 id="workspacePreferencesTitle">${setup ? "Choose your workspace" : "My workspace"}</h2>
        ${setup ? "" : '<button type="button" class="icon-button" aria-label="Close" data-workspace-close>&times;</button>'}
      </header>
      <p id="workspacePreferencesHelp">${intro}</p>
      <fieldset class="workspace-mode-options"><legend>Preferred workspace</legend>
        ${choices.map(([mode, name, description]) => `<label><input type="radio" name="workspaceMode" data-workspace-mode required value="${mode}" ${!setup && current.configured && current.mode === mode ? "checked" : ""}><span><strong>${name}</strong><small>${description}</small></span></label>`).join("")}
      </fieldset>
      <p data-workspace-status role="status"></p>
      <div class="form-actions">
        <button type="button" class="ghost-action" data-workspace-cancel>${setup ? "Sign out" : "Cancel"}</button>
        ${offline ? '<button type="button" class="ghost-action" data-workspace-retry>Retry</button>' : ""}
        <button type="submit" class="primary-action" data-save-workspace>${offline ? "Use for now" : setup ? "Save and continue" : "Save workspace"}</button>
      </div>
    </form>`;
    const form = dialog.querySelector("form");
    const choicesBox = dialog.querySelector("fieldset");
    const button = dialog.querySelector("[data-save-workspace]");
    const cancel = dialog.querySelector("[data-workspace-cancel]");
    const retry = dialog.querySelector("[data-workspace-retry]");
    const status = dialog.querySelector("[data-workspace-status]");
    const selected = () => form.querySelector("[data-workspace-mode]:checked")?.value;
    const active = () => dialog.open && user()?.id === id && approved();
    function busy(value) {
      choicesBox.disabled = cancel.disabled = value;
      if (retry) retry.disabled = value;
      button.disabled = value || !selected();
    }
    busy(false);
    choicesBox.onchange = () => { busy(false); status.textContent = ""; };
    dialog.querySelector("[data-workspace-close]")?.addEventListener("click", () => dialog.close());
    cancel.onclick = async () => {
      if (!setup) { dialog.close(); return; }
      if (!active()) return;
      busy(true);
      status.textContent = "Signing out…";
      try { await auth().signOut(); }
      catch (error) { recordError(error, "Sign out during workspace setup"); }
      if (active()) { busy(false); status.textContent = "Couldn’t sign out. Check your connection and try again."; }
    };
    if (retry) retry.onclick = async () => {
      busy(true);
      status.textContent = "Checking your workspace…";
      await refresh();
      if (active()) { busy(false); status.textContent = "Still unable to check. You can choose a workspace for now."; }
    };
    dialog.addEventListener("close", () => dialog.remove(), { once: true });
    form.onsubmit = async event => {
      event.preventDefault();
      const mode = selected();
      if (!active() || button.disabled || !modes.has(mode)) return;
      if (offline) {
        // Never overwrite a preference on another device after an inconclusive read.
        current = { mode, configured: false, temporary: true };
        scheduleNotice();
        dialog.close();
        return;
      }
      busy(true);
      status.textContent = "Saving…";
      try {
        await setMode(mode);
        if (active()) dialog.close();
      } catch {
        if (active()) {
          busy(false);
          status.textContent = "Couldn’t save your workspace. Your choice is still here. Check your connection and try again.";
        }
      }
    };
    document.body.append(dialog);
    dialog.showModal();
    return dialog;
  }

  // Keep the sign-in screen up until the first read finishes. A slow or
  // offline connection can still use a cached or temporary choice.
  async function prepare() {
    const request = refresh();
    if (hasPreference()) return;
    let timer;
    try { await Promise.race([request, new Promise(resolve => { timer = setTimeout(resolve, 8000); })]); }
    finally { clearTimeout(timer); }
  }

  window.foodBrokerWorkspace = Object.freeze({ getMode, hasPreference, getDefaultDistributor, getStockList, getNumberMode, isPreferredStock, rankProduct, prepare, refresh, setMode, openDialog });
  window.addEventListener("foodbrokerbase:workspace-ready", event => {
    if (!event.detail?.userId || event.detail.userId !== syncIdentity()) return;
    ready = true;
    mountSettingsButton();
    syncSetup();
  });
  window.addEventListener("foodbrokerbase:workspace-leaving", () => {
    ready = false;
    loadNumber += 1;
    document.querySelector("#workspacePreferencesDialog[open]")?.close();
  });
  window.addEventListener("foodbrokerbase:auth", () => {
    if (ready) { mountSettingsButton(); refresh(); }
  });
  window.addEventListener("online", () => { if (ready) refresh(); });
  window.addEventListener("focus", () => { if (ready) refresh(); });
})();
