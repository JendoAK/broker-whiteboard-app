const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const app = read('app.js');
const stock = 'broker-whiteboard-stock-lists';
const product = {id: 'p', description: 'Shared list'};
const stockBase = {version: 'v1', journalVersion: 3, value: [product]};

function syncFixture() {
  const user = {id: 'me'}, payloads = [];
  const rows = [
    {table: 'team_app_records', record_key: stock, updated_at: 'v1', data: {value: [product]}},
    {table: 'app_records', record_key: stock, updated_at: 'old', data: {value: ['obsolete']}},
    {table: 'app_records', record_key: 'samples', updated_at: 'old', data: {value: ['legacy']}},
    {table: 'team_app_records', record_key: 'samples', updated_at: 'recent', data: {value: ['shared']}},
  ];
  const client = {from(table) {
    let keys, columns, owner;
    return {
      select(fields) { columns = fields; return this; },
      eq(k, v) { if (k === 'owner_id') owner = v; return this; },
      in(k, values) { keys = values; return this; },
      then(resolve) {
        if (table === 'app_records') assert.equal(owner, user.id);
        const data = rows.filter(r => r.table === table && (!keys || keys.includes(r.record_key)))
          .map(({record_key, updated_at, data}) => {
            if (!columns.includes('data')) return {record_key, updated_at};
            payloads.push([table, record_key]);
            return {record_key, updated_at, data};
          });
        resolve({data});
      }
    };
  }};
  const ctx = vm.createContext({stockStorageKey: stock, getCloudClient: () => client,
    getCloudUser: () => user, cloudRecordType: 'app_section', teamCloudRecordType: 'team_section'});
  vm.runInContext(app.slice(app.indexOf('async function fetchCloudRowSummary('), app.indexOf('async function loadCloudSections(')), ctx);
  const readRows = async (base, cache = new Map()) => ctx.downloadChangedCloudRows(client, user,
    await ctx.fetchCloudRowSummary(), cache, base && new Map([[stock, base]]));
  return {rows, payloads, readRows, ctx};
}

test('reopen reuses the matching confirmed stock list, keeping both tracker sources and detecting subsequent changes', async () => {
  const f = syncFixture();
  const rows = await f.readRows(stockBase);
  assert.deepEqual(f.payloads, [['app_records', 'samples'], ['team_app_records', 'samples']]);
  assert.equal(rows.find(r => r.record_key === stock).data.value[0].description, 'Shared list');
  const cache = new Map(rows.map(row => [f.ctx.cloudRowCacheKey(row), row]));
  f.payloads.length = 0;
  await f.readRows(stockBase, cache);
  assert.deepEqual(f.payloads, []);
  f.rows[0].updated_at = 'v2';
  f.rows[0].data = {value: [{id: 'p', description: 'New list'}]};
  const changed = await f.readRows(stockBase, cache);
  assert.deepEqual(f.payloads, [['team_app_records', stock]]);
  assert.equal(changed.find(r => r.record_key === stock).data.value[0].description, 'New list');
  f.rows.shift();
  const afterDelete = await f.readRows(stockBase, cache);
  assert.ok(!afterDelete.some(r => r.scope === 'team' && r.record_key === stock));
});

test('a confirmed stock save supersedes an older in-memory copy without a second download', async () => {
  const f = syncFixture();
  const rows = await f.readRows(stockBase);
  const cache = new Map(rows.map(row => [f.ctx.cloudRowCacheKey(row), row]));
  f.payloads.length = 0;
  f.rows[0].updated_at = 'saved';
  const saved = {...stockBase, version: 'saved', value: [{id: 'p', description: 'Saved product'}]};
  const next = await f.readRows(saved, cache);
  assert.deepEqual(f.payloads, []);
  assert.equal(next.find(r => r.record_key === stock).data.value[0].description, 'Saved product');
});

test('missing, stale and invalid stock snapshots always download the team list', async () => {
  for (const base of [null, {...stockBase, version:'older'}, {...stockBase, journalVersion:2},
    {...stockBase, value:[]}, {...stockBase, value:[null]}, {...stockBase, value:{}}]) {
    const f = syncFixture();
    await f.readRows(base);
    assert.deepEqual(f.payloads.filter(r => r[1] === stock), [['team_app_records', stock]]);
  }
});

function initialsFixture() {
  const state = {id: 'admin', initials: 'AB', reads: [], admin: true, writes: 0};
  const values = new Map();
  const localStorage = {getItem: k => values.get(k), setItem: (k,v) => values.set(k,v), removeItem: k => values.delete(k)};
  const email = 'test@example.invalid';
  const auth = {
    getCurrentUser: () => ({id: state.id}), isSuperUser: () => state.admin,
    client: {
      rpc: async name => ({data: [name === 'get_team_profiles' ? {user_id:'1', email} : {user_id:'1', initials:state.initials}]}),
      from(table) {
        let update;
        return {
          select() {return this;}, eq() {return this;}, order() {return this;},
          update(value) {update = value; return this;},
          then(resolve) {
            assert.equal(update.data.syncWriteBase, 'v1');
            assert.equal(update.data._audit.initials, state.initials);
            state.writes++;
            resolve({data: state.conflict ? [] : [{id:1}]});
          },
          async range() {
            state.reads.push(table);
            if (state.signOut) state.admin = false;
            return {data: [{id:1, updated_at:'v1', data:{_audit:{email, initials:'AB'}}}]};
          }
        };
      }
    }
  };
  function boot(storage = localStorage) {
    const ctx = vm.createContext({window: {foodBrokerBaseAuth: auth, addEventListener() {}},
      localStorage: storage, crypto: webcrypto, TextEncoder});
    vm.runInContext(read('team-initials.js'), ctx);
    return ctx;
  }
  return {state, values, boot, email};
}

test('a successful initials sync skips both bulk reads on reopen and refreshes when the roster changes', async () => {
  const {state, values, boot, email} = initialsFixture();
  await boot().syncSavedTeamInitials();
  assert.equal(values.size, 1);
  assert.doesNotMatch(JSON.stringify([...values]), /@/);
  const next = boot();
  await next.syncSavedTeamInitials();
  assert.equal(next.currentAuditInitials({email}), 'AB');
  assert.deepEqual(state.reads, ['app_records', 'team_app_records']);
  state.initials = 'BC';
  await next.syncSavedTeamInitials();
  assert.equal(state.writes, 2);
  await boot().syncSavedTeamInitials();
  assert.equal(state.reads.length, 4);
  state.id = 'another-admin';
  await boot().syncSavedTeamInitials();
  assert.equal(state.reads.length, 6);
  state.admin = false;
  await boot().syncSavedTeamInitials();
  assert.equal(state.reads.length, 6);
});

test('conflicts and sign-out cannot mark the initials backfill complete, and storage failure falls back to memory', async () => {
  const {state, values, boot} = initialsFixture();
  state.initials = 'CD';
  state.conflict = true;
  await assert.rejects(boot().syncSavedTeamInitials(), /record changed/);
  assert.equal(values.size, 0);
  state.conflict = false;
  state.signOut = true;
  await boot().syncSavedTeamInitials();
  assert.equal(state.writes, 1);
  assert.equal(values.size, 0);
  state.admin = true;
  state.signOut = false;
  const limited = boot(new Proxy({}, {get(){throw Error('blocked');}}));
  await limited.syncSavedTeamInitials();
  await limited.syncSavedTeamInitials();
  assert.equal(state.writes, 3);
  await boot().syncSavedTeamInitials();
  assert.equal(values.size, 1);
});

test('normal sync no longer bulk reads all accounts for a retired spelling fix', () => {
  assert.doesNotMatch(app + read('people-contacts.js'), /correctPeteTeamRecords|peteCorrectionUser/);
  assert.match(app, /applyContactNameCorrections\(\)/);
});
