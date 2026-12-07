const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const sync = require('../cloud-work-sync.js');

const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const recoverySource = fs.readFileSync(path.join(root, 'sample-sync-recovery.js'), 'utf8');
const contactsSource = fs.readFileSync(path.join(root, 'people-contacts.js'), 'utf8');
const saveSource = source.slice(source.indexOf('function sampleSyncUserValid('), source.indexOf('function mergeCloudSectionValues('));
const batchSource = source.slice(source.indexOf('async function performCloudSaveSections('), source.indexOf('async function fetchCloudRowSummary('));

function setup(key = 'contacts', response = {error: {code: 'PT409', message: 'Stale version'}, status: 409}) {
  let items = [{id: 'local-entry', product: 'Unsynced browser edit', note: 'Keep this'}];
  const values = new Map(), storage = {get length() {return values.size;}, key: index => [...values.keys()][index],
    getItem: key => values.get(key) || null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key)};
  const outbox = sync.createOutbox(storage);
  if (key !== 'samples') outbox.keep('test-user', key, [], items);
  const confirmedSamples = key === 'samples' ? [{...items[0], note: 'Original note'}] : [];
  const cloudData = {value: structuredClone(confirmedSamples), directoryRevision: 'revision-a'};
  const bases = new Map([[key, 'revision-a']]);
  let calls = 0;
  const section = {key, scope: 'team', label: key, get: () => items, set: value => {items = value;}};
  const context = {
    user: {id: 'test-user'},
    console: {warn() {}},
    sampleCloudSectionKeys: new Set(['samples']),
    directoryCloudSectionKeys: new Set(['contacts', 'samples']),
    sampleCloudSnapshots: new Map([['samples', {data: {value: confirmedSamples}, version: 'revision-a'}]]),
    cloudSectionRevisions: new Map([[key, 0]]),
    pendingCloudSections: new Set([key]),
    cloudSectionConfigs: [section],
    sharedTrackerKeys: new Set(),
    trackerMigrationOwners: new Map(),
    cloudSaveRequests: 0,
    cloudWriteEpoch: 0,
    workCloudSectionKeys: new Set(),
    todoStorageKey: 'tasks', taskOutbox: outbox, workCloudBases: sync.createBases(storage),
    peopleContactsStorageKey: 'people', addressBookStorageKey: 'contacts',
    normalizePeopleContact: value => value, normalizeAddressBookEntry: value => value,
    writeLocalSection() {}, async writeCachedLocalSection() {}, async writeCloudSectionsToLocalStorage() {}, renderAfterCloudSync() {},
    failedLocalSections: new Set(),
    cloudSaveTimer: null,
    cloudSaveConfirmed: false,
    cloudSyncReady: true,
    lastCloudError: '',
    cloudRecordType: 'app_section',
    teamCloudRecordType: 'team_section',
    backupVersion: 1,
    dotOrderStorageKey: 'dot',
    normalizeSample: value => value,
    normalizeDotOrder: value => value,
    correctContactNames: value => value,
    updateRecordedInitials: value => value,
    updateSaveStatus() {},
    storePendingCloudSections() {},
    getDirectoryCloudWriteBases: () => bases,
    rememberDirectoryCloudWriteBase: (key, version) => {bases.set(key, version); return true;},
    getCloudConfig: () => section,
    localStorage: storage,
    document: {getElementById: () => null},
    window: {
      addEventListener() {},
      foodBrokerWorkSync: sync,
      foodBrokerBaseAuth: {getCurrentProfile: () => ({role: 'member'}), isPasswordRecovery: () => false},
      foodBrokerSaveStatus: {recordError() {}},
      clearTimeout() {},
      setTimeout() {return 1;}
    }
  };
  const client = {
    from: () => {const query = {select: () => query, eq: () => query,
      maybeSingle: async () => ({data: {data: structuredClone(cloudData)}, error: null})}; return query;},
    rpc: async (...args) => {calls++; return typeof response === 'function' ? response(context, ...args) : response;}
  };
  context.getCloudUser = () => context.user;
  context.getCloudClient = () => client;
  context.expandCloudSectionKeys = keys => keys;
  vm.createContext(context);
  // Exercise the same comparison and merge logic that the browser loads.
  vm.runInContext(recoverySource, context);
  vm.runInContext(saveSource + '\n' + batchSource, context);
  const payload = {record_key: key, data: {value: items}};
  return {context, client, bases, cloudData, get items() {return items;}, payload, calls: () => calls};
}

test('repeated HTTP 409 conflicts preserve the directory edits and retry against a fresh version', async () => {
  const s = setup();
  const before = JSON.stringify(s.items);
  await assert.rejects(s.context.saveDirectoryCloudPayload(s.client, s.context.user, s.payload, 0), error => {
    assert.match(error.message, /recorded edits are kept/);
    return true;
  });
  assert.equal(JSON.stringify(s.items), before);
  assert.equal(s.bases.get('contacts'), 'revision-a');
  assert.equal(s.calls(), 3);
  assert.equal(s.context.taskOutbox.list('test-user', 'contacts').length, 1);
});

for (const [code, status] of [['PT409', 409], ['40001', 500]]) {
  test(`${code} retries from fresh cloud versions and preserves the original sample snapshot and browser edit`, async () => {
    const attempts = [];
    const s = setup('samples', (context, name, args) => {
      assert.equal(name, 'save_team_sample_section');
      const sample = args.section_value.value[0];
      attempts.push([args.expected_updated_at, sample.note, sample.status]);
      // A teammate changes another field before the conditional write reaches the server.
      s.cloudData.directoryRevision = 'teammate-' + attempts.length;
      s.cloudData.value[0].status = 'Update ' + attempts.length;
      return {error: {code, message: 'Stale version'}, status};
    });
    const confirmed = structuredClone(s.context.sampleCloudSnapshots.get('samples'));
    const draft = structuredClone(s.items);
    await assert.rejects(s.context.saveDirectoryCloudPayload(s.client, s.context.user, s.payload, 0),
      error => error.name === 'DirectorySyncConflictError' && error.code === code && error.status === status);
    assert.deepEqual(attempts, [
      ['revision-a', 'Keep this', ''],
      ['teammate-1', 'Keep this', 'Update 1'],
      ['teammate-2', 'Keep this', 'Update 2']
    ]);
    assert.deepEqual(s.context.sampleCloudSnapshots.get('samples'), confirmed);
    assert.equal(s.bases.get('samples'), 'revision-a');
    assert.deepEqual(s.items, draft);
  });
}

test('a successful sample retry saves the browser note together with a teammate’s status', async () => {
  const versions = [];
  const s = setup('samples', (context, name, args) => {
    versions.push(args.expected_updated_at);
    if (versions.length === 1) {
      s.cloudData.value[0].status = 'Ordered';
      s.cloudData.directoryRevision = 'revision-b';
      return {error: {code: 'PT409', message: 'Stale version'}, status: 409};
    }
    s.cloudData.value = structuredClone(args.section_value.value);
    s.cloudData.directoryRevision = 'revision-c';
    return {data: {updatedAt: 'revision-c'}, error: null, status: 200};
  });
  assert.equal(await s.context.performCloudSaveSections(['samples'], {}), true);
  assert.deepEqual(versions, ['revision-a', 'revision-b']);
  assert.equal(s.cloudData.value[0].note, 'Keep this');
  assert.equal(s.cloudData.value[0].status, 'Ordered');
  assert.deepEqual(structuredClone(s.items), s.cloudData.value);
  assert.equal(s.bases.get('samples'), 'revision-c');
  assert.equal(s.context.sampleCloudSnapshots.get('samples').version, 'revision-c');
  assert.equal(s.context.pendingCloudSections.has('samples'), false);
  assert.equal(s.context.cloudSaveConfirmed, true);
});

test('HTTP status alone identifies a conflict', () => {
  const s = setup();
  assert.equal(s.context.isCloudSyncConflict({code: 'UNKNOWN'}, 409), true);
  assert.equal(s.context.isCloudSyncConflict({code: '42501'}, 403), false);
});

test('permission failures keep the sample snapshot and remain permission failures', async () => {
  const s = setup('samples', {error: {code: '42501', message: 'Access denied'}, status: 403});
  const confirmed = structuredClone(s.context.sampleCloudSnapshots.get('samples'));
  const draft = structuredClone(s.items);
  await assert.rejects(s.context.saveDirectoryCloudPayload(s.client, s.context.user, s.payload, 0),
    error => error.code === '42501' && error.status === 403 && error.name !== 'DirectorySyncConflictError');
  assert.equal(s.calls(), 1);
  assert.deepEqual(s.context.sampleCloudSnapshots.get('samples'), confirmed);
  assert.equal(s.bases.get('samples'), 'revision-a');
  assert.deepEqual(s.items, draft);
});

test('a denied sample save stays pending until a later save is confirmed', async () => {
  let denied = true;
  const attempts = [];
  const s = setup('samples', (context, name, args) => {
    attempts.push([args.expected_updated_at, args.section_value.value[0].note]);
    if (denied) return {error: {code: '42501', message: 'Access denied'}, status: 403};
    return {data: {updatedAt: 'revision-b'}, error: null, status: 200};
  });
  assert.equal(await s.context.performCloudSaveSections(['samples'], {}), false);
  assert.equal(s.calls(), 1);
  assert.equal(s.context.lastCloudError, 'Access denied');
  assert.equal(s.context.pendingCloudSections.has('samples'), true);
  assert.equal(s.context.cloudSaveConfirmed, false);
  assert.equal(s.items[0].note, 'Keep this');

  denied = false;
  assert.equal(await s.context.performCloudSaveSections(['samples'], {}), true);
  assert.deepEqual(attempts, [['revision-a', 'Keep this'], ['revision-a', 'Keep this']]);
  assert.equal(s.bases.get('samples'), 'revision-b');
  assert.equal(s.context.pendingCloudSections.has('samples'), false);
  assert.equal(s.context.cloudSaveConfirmed, true);
  assert.equal(s.context.lastCloudError, '');
});

test('a sample edit already saved in the cloud adopts the confirmed version without another write', async () => {
  const s = setup('samples');
  s.cloudData.value = structuredClone(s.items);
  s.cloudData.directoryRevision = 'revision-b';
  await s.context.saveDirectoryCloudPayload(s.client, s.context.user, s.payload, 0);
  assert.equal(s.calls(), 0);
  assert.equal(s.bases.get('samples'), 'revision-b');
  assert.deepEqual(s.context.sampleCloudSnapshots.get('samples').data.value, s.cloudData.value);
});

test('a contact rename in sample history does not keep requeuing a confirmed save', async () => {
  const s = setup('samples');
  const editor = {name: 'Former Name', at: '2026-11-01T12:00:00Z', initials: 'FN'};
  Object.assign(s.items[0], {_activity: [{...editor, id: 'event'}], _audit: editor});
  s.cloudData.value = structuredClone(s.items);
  // An older open tab already wrote the contact alias into its cached history.
  s.items[0]._activity[0].name = 'Current Name';
  Object.assign(s.context, {
    peopleContacts: [{name: 'Current Name', previousNames: ['Former Name']}],
    getLocalCloudCacheConfig: () => null,
    scheduleCloudSave(key) {
      s.context.pendingCloudSections.add(key);
      s.context.cloudSectionRevisions.set(key, s.context.cloudSectionRevisions.get(key) + 1);
    }
  });
  vm.runInContext(contactsSource, s.context);
  s.context.renderAfterCloudSync = s.context.applyContactNameCorrections;
  assert.equal(await s.context.performCloudSaveSections(['samples'], {}), true);
  assert.equal(s.calls(), 0);
  assert.equal(s.context.pendingCloudSections.size, 0);
  assert.equal(s.context.cloudSaveConfirmed, true);
  assert.equal(s.items[0]._activity[0].name, 'Former Name');
  assert.equal(s.items[0]._audit.name, 'Former Name');
});

test('a contact rename still updates current references without changing who made an edit', () => {
  const s = setup();
  vm.runInContext(contactsSource, s.context);
  const changed = s.context.correctContactNames({
    salesRep: 'Former Name',
    calls: [{contact: 'Former Name', _audit: {name: 'Former Name'}, _createdAudit: {name: 'Former Name'}}],
    _activity: [{name: 'Former Name'}], previousNames: ['Former Name']
  }, [['Former Name', 'Current Name']]);
  assert.equal(changed.salesRep, 'Current Name');
  assert.equal(changed.calls[0].contact, 'Current Name');
  assert.equal(changed.calls[0]._audit.name, 'Former Name');
  assert.equal(changed.calls[0]._createdAudit.name, 'Former Name');
  assert.equal(changed._activity[0].name, 'Former Name');
  assert.equal(changed.previousNames[0], 'Former Name');
});

test('a failed cloud batch retains the durable retry queue and browser entries', async () => {
  const s = setup();
  const before = JSON.stringify(s.items);
  assert.equal(await s.context.performCloudSaveSections(['contacts'], {}), false);
  assert.equal(s.context.pendingCloudSections.has('contacts'), true);
  assert.equal(s.context.cloudSaveConfirmed, false);
  assert.equal(s.context.cloudSaveRequests, 0);
  assert.equal(JSON.stringify(s.items), before);
  assert.equal(s.bases.get('contacts'), 'revision-a');
});

test('a confirmed cloud save records the new revision and clears only saved work', async () => {
  const s = setup('contacts', {data: {updatedAt: 'revision-b'}, error: null, status: 200});
  assert.equal(await s.context.performCloudSaveSections(['contacts'], {}), true);
  assert.equal(s.bases.get('contacts'), 'revision-b');
  assert.equal(s.context.pendingCloudSections.size, 0);
  assert.equal(s.context.cloudSaveConfirmed, true);
});

test('edits made during a successful save remain pending for the next save', async () => {
  const s = setup('contacts', context => {
    context.cloudSectionRevisions.set('contacts', 1);
    return {data: {updatedAt: 'revision-b'}, error: null, status: 200};
  });
  assert.equal(await s.context.performCloudSaveSections(['contacts'], {}), true);
  assert.equal(s.context.pendingCloudSections.has('contacts'), true);
  assert.equal(s.bases.get('contacts'), 'revision-b');
});

test('Product Support recognizes PT409 even without English conflict keywords', () => {
  const source = fs.readFileSync(path.join(root, 'support-samples.js'), 'utf8');
  let shown = '';
  const context = {state: {editing: {}}, text: String, details() {}, status: value => {shown = value;}};
  vm.createContext(context);
  vm.runInContext(source.slice(source.indexOf('  function failure('), source.indexOf('  function applySaved(')), context);
  context.failure({code: 'PT409', message: 'Version A'}, 'psSampleFormStatus');
  assert.match(shown, /sample changed/);
  assert.match(shown, /entries are still here/);
});
