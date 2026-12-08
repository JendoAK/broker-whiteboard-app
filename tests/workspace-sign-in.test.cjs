const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = file => fs.readFileSync(path.resolve(__dirname, "..", file), "utf8");

function fixture() {
  const listeners = {}, cached = new Map(), records = new Map(), writes = [];
  const state = { id: "first", role: "member", recovery: false };
  const client = { from(table) {
    assert.equal(table, "app_records");
    const filters = {};
    return {
      select() { return this; },
      eq(key, value) { filters[key] = value; return this; },
      async maybeSingle() {
        assert.equal(filters.owner_id, state.id);
        assert.equal(filters.record_key, "distributor-workspace");
        assert.equal(filters.record_type, "workspace-preferences");
        if (state.read) return state.read();
        const mode = records.get(filters.owner_id);
        return { data: mode ? { data: { mode } } : null };
      },
      async upsert(row) {
        if (state.failSave) return { error: new Error("Offline") };
        writes.push([row.owner_id, row.data.mode]);
        records.set(row.owner_id, row.data.mode);
        return {};
      }
    };
  } };
  let dialog = null;
  const document = {
    querySelectorAll: () => [],
    querySelector(selector) {
      if (!dialog || (selector.includes("[open]") && !dialog.open)) return null;
      if (selector.includes("[data-setup]") && !dialog.dataset.setup) return null;
      return dialog;
    },
    body: { append(node) { dialog = node; } },
    createElement(tag) {
      assert.equal(tag, "dialog");
      const actions = {}, elements = new Map();
      return {
        open: false, dataset: {}, actions, setAttribute() {},
        addEventListener(name, listener) { actions[name] = listener; },
        querySelector(selector) {
          if (selector === "form") return this;
          if (selector.includes(":checked")) return this.selected ? { value: this.selected } : null;
          if (!elements.has(selector)) elements.set(selector, { addEventListener() {} });
          return elements.get(selector);
        },
        showModal() { this.open = true; },
        close() { this.open = false; actions.close?.(); },
        remove() { if (dialog === this) dialog = null; }
      };
    }
  };
  const emit = (name, detail = {}) => listeners["foodbrokerbase:" + name]?.({ detail });
  const window = {
    addEventListener(name, listener) { listeners[name] = listener; },
    dispatchEvent() {},
    foodBrokerBaseAuth: {
      getCurrentUser: () => state.id ? { id: state.id } : null,
      getCurrentProfile: () => ({ role: state.role }),
      isPasswordRecovery: () => state.recovery,
      hasAccountSettings: true, client
    }
  };
  vm.runInNewContext(source("workspace-preferences.js"), {
    document, window, setTimeout, clearTimeout, CustomEvent: class {},
    localStorage: {
      getItem: key => cached.get(key) || null,
      setItem: (key, value) => cached.set(key, value),
      removeItem: key => cached.delete(key)
    }
  });
  const api = window.foodBrokerWorkspace;
  const start = async () => { await api.prepare(); emit("workspace-ready", { userId: state.id }); };
  async function choose(mode) {
    dialog.selected = mode;
    dialog.querySelector("fieldset").onchange();
    await dialog.querySelector("form").onsubmit({ preventDefault() {} });
  }
  return { state, api, records, cached, writes, emit, start, choose, get dialog() { return dialog; } };
}

test("a missing preference requires an explicit choice with no distributor selected", async () => {
  const f = fixture();
  await f.start();
  assert.equal(f.api.hasPreference(), false);
  assert.equal(f.api.getDefaultDistributor(), "");
  assert.equal(f.api.getStockList(), "all");
  assert.equal(f.dialog.dataset.setup, "required");
  assert.equal(f.dialog.innerHTML.match(/name="workspaceMode"/g).length, 4);
  assert.doesNotMatch(f.dialog.innerHTML, / checked|data-workspace-close/);
  assert.ok(f.dialog.querySelector("[data-save-workspace]").disabled);
  let prevented = false;
  f.dialog.actions.cancel({ preventDefault() { prevented = true; } });
  assert.ok(prevented);
  const first = f.dialog;
  await f.api.refresh();
  assert.equal(f.dialog, first);
  assert.deepEqual(f.writes, []);
});

test("every valid selection applies immediately, survives a fresh sign-in and belongs to one user", async () => {
  for (const mode of ["usFoods", "sysco", "qualitySales", "mixed"]) {
    const f = fixture();
    await f.start();
    await f.choose(mode);
    assert.equal(f.dialog, null);
    assert.deepEqual(f.writes, [["first", mode]]);
    assert.equal(f.api.getMode(), mode);
    const nextDevice = fixture();
    nextDevice.records.set("first", f.records.get("first"));
    await nextDevice.start();
    assert.equal(nextDevice.dialog, null);
    assert.equal(nextDevice.api.getMode(), mode);
    assert.ok(nextDevice.api.hasPreference());
    nextDevice.state.id = "second";
    await nextDevice.api.refresh();
    assert.equal(nextDevice.dialog.dataset.setup, "required");
    assert.equal(nextDevice.api.hasPreference(), false);
  }
});

test("a failed save keeps the selected option for retry and never marks setup complete", async () => {
  const f = fixture();
  await f.start();
  f.state.failSave = true;
  await f.choose("sysco");
  assert.ok(f.dialog.open);
  assert.equal(f.dialog.selected, "sysco");
  assert.equal(f.dialog.querySelector("[data-save-workspace]").disabled, false);
  assert.equal(f.api.hasPreference(), false);
  assert.equal(f.cached.size, 0);
  f.state.failSave = false;
  await f.choose("sysco");
  assert.deepEqual(f.writes, [["first","sysco"]]);
  assert.equal(f.dialog, null);
});

test("offline choices never replace an existing saved preference", async () => {
  const f = fixture();
  f.records.set("first", "qualitySales");
  f.state.read = () => ({ error: new Error("Offline") });
  await f.start();
  assert.equal(f.dialog.dataset.setup, "offline");
  await f.choose("sysco");
  assert.equal(f.api.getMode(), "sysco");
  assert.equal(f.api.hasPreference(), false);
  assert.equal(f.cached.size, 0);
  assert.deepEqual(f.writes, []);
  f.state.read = null;
  await f.api.refresh();
  assert.equal(f.api.getMode(), "qualitySales");
  assert.equal(f.dialog, null);
});

test("a cached choice works offline but a confirmed missing or invalid preference prompts again", async () => {
  const f = fixture();
  f.cached.set("foodbroker-workspace:first", JSON.stringify({mode:"usFoods"}));
  f.state.read = () => ({error:new Error("Unavailable")});
  await f.start();
  assert.equal(f.dialog, null);
  assert.equal(f.api.getMode(), "usFoods");
  f.state.read = null;
  f.records.set("first", "outdated");
  await f.api.refresh();
  assert.equal(f.dialog.dataset.setup, "required");
  assert.equal(f.cached.size, 0);
});

test("late preference reads cannot reopen setup or replace a more recent selection", async () => {
  const f = fixture();
  await f.start();
  let finish;
  f.state.read = () => new Promise(resolve => { finish = resolve; });
  const pending = f.api.refresh();
  await f.choose("qualitySales");
  finish({data:null});
  await pending;
  assert.equal(f.api.getMode(), "qualitySales");
  assert.equal(f.dialog, null);
});

test("setup stays out of sign-out, password recovery, pending approval and Product Support", async () => {
  for (const account of [{id:""}, {recovery:true}, {role:"pending"}, {role:"product_support"}]) {
    const f = fixture();
    Object.assign(f.state, account);
    await f.start();
    assert.equal(f.dialog, null);
    assert.deepEqual(f.writes, []);
  }
});

test("the sign-in files in the page and offline cache agree", () => {
  const html = source("index.html");
  const shell = vm.runInNewContext(source("service-worker.js").split("self.addEventListener")[0] + "\nAPP_SHELL;");
  for (const name of ["main-workspace-loader.js","workspace-preferences.js","workspace-preferences.css","app.js"]) {
    const urls = shell.filter(url => url.startsWith("./"+name+"?v="));
    assert.equal(urls.length, 1, name);
    assert.ok(html.includes('"'+urls[0].slice(2)+'"'), name);
  }
});
