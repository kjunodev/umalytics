import test from 'node:test';
import { draftSnapshotFixture } from './fixtures/stamina-draft.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { canonicalJson } from '../apps/desktop/src/canonicalJson.mjs';
import ts from 'typescript';
import bundled from '../apps/desktop/src-tauri/data/role-kits.json' with { type: 'json' };
import pool from '../apps/desktop/src-tauri/data/drafter-map-pool-global.json' with { type: 'json' };

function module(path, imports = {}) {
  const exports = {};
  const compiled = ts.transpileModule(fs.readFileSync(new URL(path, import.meta.url), 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
  vm.runInNewContext(compiled, { exports, structuredClone, require: name => imports[name] });
  return exports;
}
const types = module('../apps/desktop/src/staminaTypes.ts');
const state = module('../apps/desktop/src/staminaState.ts', {
  './staminaTypes': types, './staminaScreenshot': module('../apps/desktop/src/staminaScreenshot.ts'),
});
const presets = module('../apps/desktop/src/staminaPresetState.ts', { './staminaTypes': types, './staminaState': state, '../src-tauri/data/role-kits.json': { default: bundled } });
const blessing = module('../packages/core/src/room/blessing.ts', { '../umas/umaPortraits': { normalizeUmaOutfitId: id => id } });
const draft = module('../apps/desktop/src/staminaDraft.ts', { './staminaTypes': types, '@umalytics/core/room/blessing': blessing, './canonicalJson.mjs': { canonicalJson } });
const answers = module('../apps/desktop/src/staminaAnswers.ts', { './staminaDraft': draft });
const catalog = { courses: pool.maps.map(m => ({ ...m, track_name: m.track, surface: m.surface === 'Turf' ? 1 : 2 })),
  skills: [...new Set(Object.values(bundled).filter(Array.isArray).flat()), 202051, 210052, 201241].map(id => ({ id, rarity: 'white' })).concat([{ id: 1, rarity: 'unique' }]) };
const plain = v => JSON.parse(JSON.stringify(v));
function snapshot(maps = []) { return { source: 'synced-draft-state', updatedAt: 1, teams: { team1: { id: 'team1', maps, umas: [] }, team2: { id: 'team2', maps: [], umas: [] } } }; }
const map = (course = pool.maps[0]) => ({ mapId: course.id, track: course.track, distance: course.distance, surface: course.surface, variant: course.variant, status: 'selected', team: 'team1', name: 'Fixture race', ground: 'Firm', weather: 'Cloudy', season: 'Winter' });

test('draft chooses selected races and tiebreaker, resolves IDs before metadata and excludes vetoes', () => {
  const selected = map(), snap = snapshot([selected, { ...map(), status: 'vetoed' }, { ...map(), status: 'unknown' }]);
  snap.tiebreakerMap = { ...map(pool.maps[1]), mapId: undefined };
  snap.teams.team2.maps.push(map(pool.maps[2]));
  const races = draft.draftRaces(snap, catalog);
  assert.equal(races.length, 3);
  assert.deepEqual(plain(races[0].race), { map_id: selected.mapId, ground_condition: 1, weather: 2, season: 4 });
  assert.equal(races[2].race.map_id, pool.maps[1].id);
  assert.equal(draft.draftRaces(undefined, catalog).length, 0);
  selected.track = 'Bad metadata';
  assert.equal(draft.draftRaces(snap, catalog)[0].race.map_id, selected.mapId);
});

test('draft does not guess unknown courses, variants, ambiguous courses or missing conditions', () => {
  for (const broken of [{ ...map(), mapId: 'missing', track: 'Unknown' }, { ...map(), mapId: undefined, variant: 'Unknown' }, { ...map(), ground: '' }, { ...map(), weather: 'Fog' }]) assert.equal(draft.draftRaces(snapshot([broken]), catalog)[0].race, undefined);
  const c = catalog.courses[0];
  assert.equal(draft.draftRaces(snapshot([{ ...map(), mapId: undefined }]), { ...catalog, courses: [c, { ...c, id: 'duplicate' }] })[0].label, 'Unknown course');
  for (let i = 0; i < 4; i++) {
    const r = draft.draftRaces(snapshot([{ ...map(), ground: types.groundNames[i], weather: types.weatherNames[i], season: types.seasonNames[i] }]), catalog)[0].race;
    assert.deepEqual([r.ground_condition, r.weather, r.season], [i + 1, i + 1, i + 1]);
  }
});

test('draft fingerprint ignores unrelated feed updates and detects conditions, races and room changes', () => {
  const s = snapshot([map()]), fingerprint = () => draft.draftFingerprint(s, draft.draftRaces(s, catalog)), before = fingerprint();
  s.updatedAt++; s.phase = 'uma-pick'; s.teams.team1.umas.push({ name: 'Fixture' });
  assert.equal(fingerprint(), before);
  s.teams.team1.maps[0].weather = 'Rainy'; assert.notEqual(fingerprint(), before);
  const changed = fingerprint(); s.matchCode = 'ABC123'; assert.notEqual(fingerprint(), changed);
});

test('manual course choice is explicit, scoped to the match and keeps live draft conditions', () => {
  const unknown = { ...map(), mapId: 'unknown', track: 'Fuchu' };
  const snap = { ...snapshot([unknown]), matchCode: 'ABC123' };
  const unresolved = draft.draftRaces(snap, catalog)[0];
  assert.equal(unresolved.race, undefined);
  const choices = { ABC123: { [unresolved.choiceKey]: pool.maps[1].id } };
  assert.equal(draft.draftRaces(snap, catalog, choices)[0].race.map_id, pool.maps[1].id);
  unknown.ground = 'Heavy'; unknown.weather = 'Rainy'; unknown.season = 'Summer';
  unknown.details = 'Heavy · Rainy · Summer';
  assert.deepEqual(plain(draft.draftRaces(snap, catalog, choices)[0].race), { map_id: pool.maps[1].id, ground_condition: 4, weather: 3, season: 2 });
  assert.equal(draft.draftRaces({ ...snap, matchCode: 'XYZ789' }, catalog, choices)[0].race, undefined);
  assert.equal(draft.draftRaces({ ...snap, matchCode: undefined }, catalog, choices)[0].race, undefined);
  assert.equal(draft.draftRaces(snap, catalog, { ABC123: { [unresolved.choiceKey]: 'not-in-pool' } })[0].race, undefined);
  unknown.weather = 'Fog';
  assert.equal(draft.draftRaces(snap, catalog, choices)[0].reason, 'Unknown or missing conditions');
  const known = { ...snapshot([map()]), matchCode: 'ABC123' };
  assert.equal(draft.draftRaces(known, catalog, choices)[0].race.map_id, pool.maps[0].id);
});

test('ballpark uses each kit, keeps stamina and clears user uniques; Runaway is Front plus 202051', () => {
  const memory = presets.restorePresets(undefined, catalog), current = structuredClone(types.defaultStaminaInput.build);
  current.stats.stamina = 1190; current.skills = [{ id: 1, level: 6 }];
  presets.roles.forEach((role, i) => {
    const b = presets.ballparkBuild(role, memory, current);
    assert.deepEqual(plain(b.stats), { speed: 1500, stamina: 1190, pow: 1200, guts: 800, wiz: 1200 });
    assert.equal(types.strategy(b), i + 1); assert.equal(b.motivation, 5);
    assert(b.skills.every(s => s.id !== 1));
    assert.deepEqual(plain(b.skills.map(s => s.id)), [...bundled[role], ...(role === 'runaway' ? [202051] : [])]);
  });
  const runaway = presets.ballparkBuild('runaway', memory, current);
  assert.equal(runaway.running_style, 1);
  assert(!types.withStrategy(runaway, 1).skills.some(s => s.id === 202051));
});

test('presets validate corrupt data, preserve empty kit overrides and keep bundled updates separate', () => {
  const memory = presets.restorePresets({ kits: { front: [], pace: [200331, 200331, 999, 1] }, defaults: { stats: { speed: 1550, pow: 9000 } }, builds: [{ id: 'one', name: '  Saved  ', build: { stats: { stamina: 1234 }, skills: [{ id: 999 }, { id: 1, level: 6 }] } }, { id: 'one', name: 'Duplicate' }, null] }, catalog);
  assert.deepEqual(plain(memory.kits), { front: [], pace: [200331] });
  assert.equal(memory.defaults.stats.speed, 1550); assert.equal(memory.defaults.stats.pow, 1200);
  assert.equal(memory.builds.length, 1); assert.equal(memory.builds[0].name, 'Saved');
  assert.equal(memory.builds[0].build.stats.stamina, 1234);
  assert.deepEqual(plain(memory.builds[0].build.skills), [{ id: 1, level: 6 }]);
  assert.equal(presets.ballparkBuild('front', memory, types.defaultStaminaInput.build).skills.length, 0);
  assert.equal(memory.kits.late, undefined);
});

test('unset stamina uses 600 or the configured Presets default, and explicit saved stamina wins', () => {
  const missing = state.restoreStaminaMemory({ input: { build: { stats: { speed: 1234 } } } }, catalog).input;
  const explicit = state.restoreStaminaMemory({ input: { build: { stats: { stamina: 800 } } } }, catalog).input;
  const defaults = presets.restorePresets({ defaults: { stats: { stamina: -1 } } }, catalog);
  assert.equal(defaults.defaults.stats.stamina, 600);
  assert.equal(types.staminaEngineInput(missing).build.stats.stamina, 600);
  defaults.defaults.stats.stamina = 777;
  assert.equal(types.staminaEngineInput(missing, defaults.defaults.stats.stamina).build.stats.stamina, 777);
  assert.equal(presets.ballparkBuild('pace', defaults, missing.build).stats.stamina, 777);
  assert.equal(presets.ballparkBuild('pace', defaults, explicit.build).stats.stamina, 800);
});

test('what-if chips use a bracketed stable 95% crossing and the run’s measured recovery credit', () => {
  const result = {
    input: { target: 90 }, thresholds: { joint: 1070 }, needed_effective_stamina: { joint: 1251 },
    current: { stamina: 800, joint_percent: 40 }, heal_equivalents: [{ stamina: 150 }],
    curve: [{ stamina: 1000, joint_percent: 80 }, { stamina: 1100, joint_percent: 96 },
      { stamina: 1150, joint_percent: 93 }, { stamina: 1200, joint_percent: 96 }],
  };
  assert.equal(answers.noRecoveryStamina(result), 1260);
  assert.equal(answers.higherTargetStamina(result), 1200);
  assert.equal(answers.staminaMargin(result), -270);
  assert.equal(answers.staminaMargin({ ...result, current: { stamina: 1150, joint_percent: 87 } }), null);
  assert.equal(answers.staminaMargin({ ...result, current: { stamina: 1150, joint_percent: 91 } }), 80);
  assert.equal(answers.higherTargetStamina({ ...result, curve: result.curve.slice(0, -1) }), null);
  assert.equal(answers.higherTargetStamina({ ...result, curve: result.curve.slice(-1) }), null);
  assert.equal(answers.higherTargetStamina({ ...result, input: { target: 95 } }), null);
  assert.equal(answers.higherTargetStamina({ ...result, thresholds: { joint: null } }), null);
  assert.equal(answers.noRecoveryStamina({ ...result, heal_equivalents: [{ stamina: 0 }] }), null);
  assert.equal(answers.noRecoveryStamina({ ...result, thresholds: { joint: null } }), null);
});

test('per-stamina table trims only fully zero and fully complete tails and keeps the user row', () => {
  const point = (stamina, full, survival = full, joint = full, seeds = 32) =>
    ({ stamina, full_spurt_percent: full, survival_percent: survival, joint_percent: joint, seeds });
  const curve = [point(600, 0), point(700, 0), point(750, 0, 5, 0), point(850, 80, 100, 78),
    point(900, 100, 100, 98), point(1000, 100), point(1050, 100)];
  const values = (current, samples = curve) => plain(answers.staminaTableRows(samples, current).map(row => row?.stamina ?? 'gap'));
  assert.deepEqual(values(point(650, 0)), [650, 'gap', 700, 750, 850, 900, 1000]);
  assert.deepEqual(values(point(1050, 100)), [700, 750, 850, 900, 1000, 'gap', 1050]);
  assert.deepEqual(values(point(800, 45)), [700, 750, 800, 850, 900, 1000]);
  assert.deepEqual(values(point(1050, 100), curve.slice(2, 5)), [750, 850, 900, 'gap', 1050]);
  assert.deepEqual(values(point(800, 45), []), [800]);
  const current = point(850, 90, 100, 90, 256);
  const rows = answers.staminaTableRows([...curve].reverse(), current);
  assert.equal(rows.filter(row => row?.stamina === 850).length, 1);
  assert.equal(rows.find(row => row?.stamina === 850), current);
});

test('old showAll state is discarded; target and draft inputs restore independently', () => {
  const restored = state.restoreStaminaMemory({ showAll: true, input: { target: 95, build: { stats: { stamina: 700 }, skills: [{ id: 201241 }, { id: 210052 }] } }, draftInput: { target: 99, build: { stats: { stamina: 1500 } } } }, catalog);
  assert.equal('showAll' in restored, false); assert.equal(restored.input.target, 95);
  assert.equal(restored.input.build.stats.stamina, 700); assert.equal(restored.draftInput.target, 99);
  assert.equal(restored.draftInput.build.stats.stamina, 1500); assert.equal(restored.input.build.skills.length, 2);
  assert.equal(state.restoreStaminaMemory({ input: { target: 100 } }, catalog).input.target, 90);
});

test('seven-race screenshot fixture resolves the full pool and partial draft stays partial', () => {
  const full = draft.draftRaces(draftSnapshotFixture(), catalog);
  assert.equal(full.length, 7); assert(full.every(r => r.race));
  assert.equal(draft.draftRaces(draftSnapshotFixture(true), catalog).length, 1);
});


test('draft reuses completed checks across late picks, moves and cancellation, with exact engine inputs only', () => {
  const slots = draft.draftRaces(draftSnapshotFixture(), catalog);
  const input = types.defaultStaminaInput;
  const previous = { matchCode: 'ABC123', slots: [...slots.slice(0, 4), slots[6]], input,
    results: [0, 1, 2, 3, 6].map(index => ({ index })) };
  const plan = (changes = {}, room = 'ABC123') => draft.draftBatch(slots, room, { ...input, ...changes }, previous);
  const next = plan({ request_id: 'new', race: slots[4].race });
  assert.deepEqual(plain(next.pending), [4, 5]);
  assert.equal(next.results[6], previous.results[4]);
  const partial = { ...previous, slots, results: next.results };
  partial.results[4] = { index: 4 };
  assert.deepEqual(plain(draft.draftBatch(slots, 'ABC123', input, partial).pending), [5]);
  partial.results[5] = { index: 5 };
  assert.equal(draft.draftBatch(slots, 'ABC123', input, partial).pending.length, 0);
  for (const key of ['ground_condition', 'season', 'weather', 'map_id']) {
    const changed = slots.map((slot, i) => i === 2 ? { ...slot, race: { ...slot.race, [key]: key === 'map_id' ? 'other' : 1 } } : slot);
    assert.deepEqual(plain(draft.draftBatch(changed, 'ABC123', input, partial).pending), [2]);
  }
  assert.equal(plan({}, 'other').pending.length, 7);
  for (const change of [{ target: 95 }, { seeds: 12 }, { field: 'mirror' }, { rushed: false },
    { build: { ...input.build, skills: [{ id: 1, level: 1 }] } }, { build: { ...input.build, stats: { ...input.build.stats, stamina: 701 } } }]) {
    assert.equal(plan(change).pending.length, 7);
  }
  const unknown = draft.draftBatch([{ raw: 'unknown' }, slots[4]], 'ABC123', input, previous);
  assert.deepEqual(plain(unknown.pending), [1]);
  assert.equal(unknown.results[0], undefined);
});

test('skipped draft races are never queued and keep their finished results', () => {
  const slots = draft.draftRaces(draftSnapshotFixture(), catalog);
  const input = types.defaultStaminaInput;
  const skip = new Set([slots[1].raw, slots[4].raw]);
  assert.deepEqual(plain(draft.draftBatch(slots, 'ABC123', input, undefined, skip).pending), [0, 2, 3, 5, 6]);
  const previous = { matchCode: 'ABC123', slots, input, results: slots.map((_, index) => index === 1 ? { index } : undefined) };
  const plan = draft.draftBatch(slots, 'ABC123', input, previous, skip);
  assert.equal(plan.results[1], previous.results[1]);
  assert.deepEqual(plain(plan.pending), [0, 2, 3, 5, 6]);
  assert.deepEqual(plain(draft.draftBatch(slots, 'ABC123', input, previous).pending), [0, 2, 3, 4, 5, 6]);
});

test('unknown course diagnostics preserve exact drafter details and include only requested metadata', () => {
  const slot = { raw: 'Unknown track · 2000 · Turf · Firm', choiceKey: 'id:unknown', reason: 'No exact course in the drafter pool', label: 'Unknown course', secret: 'excluded' };
  assert.equal(draft.unknownCourseDiagnostics('ABC123', 3, slot, '0.1.0', '2026-11-04'), [
    'Room code: ABC123', 'Race number: 3', 'Raw course: Unknown track · 2000 · Turf · Firm', 'choiceKey: id:unknown',
    'Reason: No exact course in the drafter pool', 'App version: 0.1.0', 'Engine data version: 2026-11-04'
  ].join('\n'));
  const text = draft.unknownCourseDiagnostics(undefined, 1, { raw: '', label: 'Unknown course' }, '0.1.0');
  assert(text.includes('Room code: Unavailable'));
  assert(text.includes('choiceKey: Unavailable'));
  assert(!text.includes('Engine data version'));
  assert(!text.includes('excluded'));
});

test('Godolphin Barb runs drafted courses Sunny / Firm and leaves the season alone', () => {
  const rainy = { ...map(), ground: 'Heavy', weather: 'Rainy', season: 'Summer' };
  const tiebreaker = { ...map(pool.maps[1]), mapId: undefined, ground: 'Soft', weather: 'Snowy', season: 'Spring' };
  const snap = snapshot([rainy, { ...map(pool.maps[2]), ground: '', weather: '', season: 'Fall' }]);
  snap.tiebreakerMap = tiebreaker;
  const without = draft.draftRaces(snap, catalog);
  assert.deepEqual(plain(without[0].race), { map_id: rainy.mapId, ground_condition: 4, weather: 3, season: 2 });
  assert.equal(without[1].race, undefined, 'without the blessing a missing condition is still not guessed');
  snap.blessing = { goddess: 'godolphin-barb' };
  const barb = draft.draftRaces(snap, catalog);
  assert.deepEqual(plain(barb[0].race), { map_id: rainy.mapId, ground_condition: 1, weather: 1, season: 2 });
  assert.deepEqual(plain(barb[1].race), { map_id: pool.maps[2].id, ground_condition: 1, weather: 1, season: 3 });
  assert.deepEqual(plain(barb[2].race), { map_id: pool.maps[1].id, ground_condition: 1, weather: 1, season: 1 });
  assert.notEqual(draft.draftFingerprint(snap, barb), draft.draftFingerprint({ ...snap, blessing: undefined }, without), 'the blessing changes the run');
  assert.equal(rainy.ground, 'Heavy', 'the snapshot itself is never rewritten');
});

test('Barb conditions already present in the data are unchanged and other goddesses never touch conditions', () => {
  const sunnyFirm = { ...map(), ground: 'Firm', weather: 'Sunny', season: 'Spring' };
  const barb = snapshot([sunnyFirm]); barb.blessing = { goddess: 'godolphin-barb' };
  assert.deepEqual(plain(draft.draftRaces(barb, catalog)[0].race), { map_id: sunnyFirm.mapId, ground_condition: 1, weather: 1, season: 1 });
  for (const goddess of ['darley-arabian', 'byerley-turk', 'unknown-goddess']) {
    const other = snapshot([{ ...map(), ground: 'Heavy', weather: 'Rainy', season: 'Winter' }]); other.blessing = { goddess };
    assert.deepEqual(plain(draft.draftRaces(other, catalog)[0].race), { map_id: pool.maps[0].id, ground_condition: 4, weather: 3, season: 4 });
  }
});
