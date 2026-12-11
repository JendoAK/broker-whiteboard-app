const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = name => fs.readFileSync(path.join(__dirname, "..", name), "utf8");
const recordType = "market_visit_favorite";
const item = (id, aliases = [id]) => ({ id, aliasProductIds: aliases });

function device(records = new Map()) {
  const state = { user: "alice", role: "member", requests: 0 };
  const client = { from(table) {
    assert.equal(table, "app_records");
    const filters = {};
    function rows(owner) {
      assert.equal(owner, state.user);
      if (!records.has(owner)) records.set(owner, new Set());
      return records.get(owner);
    }
    async function run(operation) {
      state.requests++;
      if (state.before) await state.before();
      if (state.fail) return { error: new Error("Connection failed") };
      const result = operation();
      state.after?.();
      return result;
    }
    return {
      select(columns) { assert.equal(columns, "record_key"); return this; },
      eq(name, value) { filters[name] = value; return this; },
      order(key) { assert.equal(key, "record_key"); return this; },
      range(start, end) {
        return run(() => {
          assert.equal(filters.record_type, recordType);
          return { data: [...rows(filters.owner_id)].sort().slice(start, end + 1).map(record_key => ({ record_key })) };
        });
      },
      upsert(row, options) {
        return run(() => {
          assert.equal(row.record_type, recordType);
          assert.equal(row.created_by, row.owner_id);
          assert.equal(row.updated_by, row.owner_id);
          assert.equal(options.onConflict, "owner_id,record_type,record_key");
          rows(row.owner_id).add(row.record_key);
          return {};
        });
      },
      delete() { return this; },
      in(key, values) {
        return run(() => {
          assert.equal(key, "record_key");
          assert.equal(filters.record_type, recordType);
          for (const value of values) rows(filters.owner_id).delete(value);
          return {};
        });
      }
    };
  } };
  const window = { foodBrokerBaseAuth: {
    client, getCurrentUser: () => ({ id: state.user }),
    getCurrentProfile: () => ({ id: state.user, role: state.role }),
    isPasswordRecovery: () => state.recovery
  } };
  vm.runInNewContext(source("market-visit-favorites.js"), { window });
  return { state, records, open: window.foodBrokerVisitFavorites.forCurrentUser };
}

test("stars belong to the signed-in account across devices and account switches", async () => {
  const first = device(), second = device(first.records);
  const alice = first.open(), otherDevice = second.open();
  await Promise.all([alice.set(item("one"), true), otherDevice.set(item("two"), true)]);
  await alice.load();
  assert.ok(alice.has(item("one")) && alice.has(item("two")));
  first.state.user = "bob";
  const bob = first.open();
  await bob.load();
  assert.equal(alice.has(item("one")), false);
  assert.equal(bob.has(item("one")), false);
  await assert.rejects(alice.set(item("one"), false));
  await bob.set(item("one"), true);
  await otherDevice.load();
  await otherDevice.set(item("one"), false);
  await bob.load();
  assert.ok(bob.has(item("one")));
  first.state.user = "alice";
  const again = first.open();
  await again.load();
  assert.equal(again.has(item("one")), false);
  assert.ok(again.has(item("two")));
});

test("star follows equivalent distributor rows and promoted new products while keeping packs and namespaces distinct", async () => {
  const d = device(), favorites = d.open();
  const window = {};
  vm.runInNewContext(source("product-catalog.js"), { window });
  const product = { description: "Roll", vendor: "Bakery", manufacturerNumber: "M1", packaging: "12/2 oz" };
  const library = { ...product, id: "idea", isNewEventProduct: true };
  const stocks = [
    { ...product, id: "usf", distributor: "US Foods", apn: "100" },
    { ...product, id: "sys", distributor: "Sysco", supc: "200" },
    { ...product, id: "large", distributor: "US Foods", packaging: "4/5 lb", apn: "101" }
  ];
  const choices = preferred => window.foodBrokerProducts.visitChoices(stocks, [library], [], stocks, p => p.distributor === preferred);
  await favorites.set(library, true);
  assert.equal(favorites.has(item("idea")), false);
  const usf = choices("US Foods"), sys = choices("Sysco");
  assert.ok(favorites.has(usf.find(p => p.id === "usf")));
  assert.equal(favorites.has(usf.find(p => p.id === "large")), false);
  await favorites.set(sys.find(p => p.id === "sys"), false);
  assert.equal(favorites.has(library), false);
  await favorites.set(sys.find(p => p.id === "sys"), true);
  await favorites.load();
  assert.ok(favorites.has(usf.find(p => p.id === "usf")));
  assert.equal(favorites.has(usf.find(p => p.id === "large")), false);
});

test("a reopened picker waits for a save in flight and a failed update can be retried", async () => {
  const d = device(), favorites = d.open(), p = item("one");
  let release;
  d.state.before = () => { delete d.state.before; return new Promise(resolve => { release = resolve; }); };
  const write = favorites.set(p, true);
  const read = d.open().load();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(d.state.requests, 1);
  release();
  await Promise.all([write, read]);
  assert.ok(favorites.has(p));
  d.state.fail = true;
  await assert.rejects(favorites.set(p, false), /Connection failed/);
  await assert.rejects(favorites.load(), /Connection failed/);
  assert.ok(favorites.has(p));
  d.state.fail = false;
  await favorites.set(p, false);
  await favorites.load();
  assert.equal(favorites.has(p), false);
});

test("loads all pages of stars and rejects a stale response after an account change", async () => {
  const d = device(new Map([["alice", new Set(Array.from({length: 1002}, (_, i) => "stock:p" + i))]]));
  const favorites = d.open();
  await favorites.load();
  assert.equal(d.state.requests, 3);
  assert.ok(favorites.has(item("p999")));
  d.state.after = () => { d.state.user = "bob"; };
  await assert.rejects(favorites.load(), /signed-in account/);
  assert.equal(favorites.has(item("p999")), false);
  delete d.state.after;
  const bob = d.open();
  await bob.load();
  assert.equal(bob.has(item("p999")), false);
});

test("only an approved signed-in account can read or write product stars", async () => {
  const d = device();
  for (const [user, role, recovery] of [["", "member"], ["p", "pending"], ["p", "product_support"], ["p", "member", true]]) {
    Object.assign(d.state, { user, role, recovery });
    const favorites = d.open();
    await assert.rejects(favorites.load());
    await assert.rejects(favorites.set(item("one"), true));
  }
  assert.equal(d.state.requests, 0);
  for (const role of ["member", "admin", "super_user"]) {
    Object.assign(d.state, { user: role, role, recovery: false });
    const favorites = d.open();
    await favorites.set(item("one"), true);
    assert.ok(favorites.has(item("one")));
  }
});
