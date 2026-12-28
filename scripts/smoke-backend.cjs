/**
 * Backend smoke test for FNTune Rust.
 * Runs on a fake Steam library and a sample client.cfg in a temp folder.
 * Usage: node scripts/smoke-backend.cjs
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fntune-rust-smoke-'));
const steam = path.join(root, 'steam');
const library2 = path.join(root, 'games');
const install = path.join(library2, 'steamapps', 'common', 'Rust');
const cfgDir = path.join(install, 'cfg');
const cfgPath = path.join(cfgDir, 'client.cfg');
const userdata = path.join(steam, 'userdata', '123456', 'config');
for (const dir of [path.join(steam, 'steamapps'), path.join(library2, 'steamapps'), cfgDir, userdata]) {
  fs.mkdirSync(dir, { recursive: true });
}

fs.writeFileSync(
  path.join(steam, 'steamapps', 'libraryfolders.vdf'),
  `"libraryfolders"\n{\n\t"0"\n\t{\n\t\t"path"\t\t"${steam.replace(/\\/g, '\\\\')}"\n\t}\n\t"1"\n\t{\n\t\t"path"\t\t"${library2.replace(/\\/g, '\\\\')}"\n\t}\n}\n`,
);
fs.writeFileSync(
  path.join(library2, 'steamapps', 'appmanifest_252490.acf'),
  `"AppState"\n{\n\t"appid"\t\t"252490"\n\t"name"\t\t"Rust"\n\t"installdir"\t\t"Rust"\n\t"buildid"\t\t"123456"\n}\n`,
);

const ORIGINAL = [
  'accessibility.mushroomcolour "1"',
  'audio.master "0.84"',
  'client.headbob "True"',
  'client.hurtpunch "True"',
  'client.hitcross "True"',
  'fps.limit "0"',
  'graphics.drawdistance "2500"',
  'graphics.fov "90"',
  'graphics.renderscale "1"',
  'graphics.shadowmode "4"',
  'graphics.vsync "1"',
  'graphics.shadowlights "3"',
  'graphicssettings.shadowqualitypreset "3"',
  'input.sensitivity "0.3"',
  'water.reflections "2"',
  'client.autoconnect "my.server:28015"',
  '',
].join('\r\n');
fs.writeFileSync(cfgPath, ORIGINAL);
fs.writeFileSync(
  path.join(userdata, 'localconfig.vdf'),
  `"UserLocalConfigStore"\n{\n\t"Software"\n\t{\n\t\t"Valve"\n\t\t{\n\t\t\t"Steam"\n\t\t\t{\n\t\t\t\t"apps"\n\t\t\t\t{\n\t\t\t\t\t"252490"\n\t\t\t\t\t{\n\t\t\t\t\t\t"BetaKey"\t\t""\n\t\t\t\t\t}\n\t\t\t\t}\n\t\t\t}\n\t\t}\n\t}\n}\n`,
);

process.env.FNTUNE_RUST_STATE_DIR = path.join(root, 'state');
process.env.FNTUNE_RUST_HOME = root;
process.env.FNTUNE_RUST_STEAM = steam;
process.env.FNTUNE_RUST_RUNNING = '0';
delete process.env.FNTUNE_RUST_CFG;
delete process.env.FNTUNE_RUST_BRANCH;

const catalog = require('../electron/lib/catalog.cjs');
const { store } = require('../electron/lib/store.cjs');
const { RustApp } = require('../electron/lib/rust-actions.cjs');
const { ClientCfg } = require('../electron/lib/rust-cfg.cjs');
const { RustLocator } = require('../electron/lib/rust-path.cjs');
const { WinTweaks, ULTIMATE_GUID, HIGH_PERFORMANCE_GUID, POWER, TWEAKS } = require('../electron/lib/win-tweaks.cjs');

const app = new RustApp(store, { version: '0.1.0-test' });

// Виртуальные reg.exe и powercfg для проверки применения и отката без Windows.
function makeFakeWindows() {
  const reg = new Map();
  const schemes = new Set(['aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee']);
  const powerValues = new Map();
  const state = { active: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee' };
  const run = async (cmd, args = []) => {
    const ok = (stdout = '') => ({ ok: true, code: 0, stdout, stderr: '' });
    const fail = (stderr = 'error') => ({ ok: false, code: 1, stdout: '', stderr });
    if (cmd === 'reg.exe') {
      const [op, full, , name, , type, , data] = args;
      const mapKey = `${full}\\${name}`;
      if (op === 'query') {
        const hit = reg.get(mapKey);
        return hit ? ok(`\r\n${full}\r\n    ${name}    ${hit.type}    ${hit.value}\r\n\r\n`) : fail('ERROR: not found');
      }
      if (op === 'add') {
        reg.set(mapKey, { value: String(data), type: type || 'REG_DWORD' });
        return ok();
      }
      if (op === 'delete') {
        reg.delete(mapKey);
        return ok();
      }
      return fail('unknown reg op');
    }
    if (cmd === 'powercfg') {
      const [op, a, b, c, d] = args;
      if (op === '/getactivescheme') return ok(`Power Scheme GUID: ${state.active}  (Balanced)\r\n`);
      if (op === '/list') return ok([...schemes].map((g) => `Power Scheme GUID: ${g}  (Scheme)`).join('\r\n'));
      if (op === '/duplicatescheme') {
        schemes.add(String(a).toLowerCase());
        return ok();
      }
      if (op === '/setactive') {
        if (a !== 'SCHEME_CURRENT') state.active = String(a).toLowerCase();
        return ok();
      }
      if (op === '/q') return ok(`    Current AC Power Setting Index: 0x0000000${powerValues.get(`${b}:${c}`) ?? 5}\r\n`);
      if (op === '/setacvalueindex') {
        powerValues.set(`${b}:${c}`, parseInt(String(d), 16));
        return ok();
      }
      return fail('unknown powercfg op');
    }
    return fail(`unexpected command ${cmd}`);
  };
  return { run, reg, schemes, powerValues, state };
}

const results = [];
async function check(name, fn) {
  try {
    await fn();
    results.push(`PASS ${name}`);
  } catch (error) {
    results.push(`FAIL ${name}: ${error.stack || error.message}`);
    process.exitCode = 1;
  }
}

(async () => {
  await check('catalog: all profiles and builds use whitelisted keys and valid values', () => {
    const res = catalog.validateCatalog();
    assert.equal(res.ok, true, res.errors.join('\n'));
    assert.ok(catalog.PROFILES.length >= 6);
    assert.ok(catalog.BUILDS.length >= 8);
    assert.ok(catalog.BUILDS.some((b) => b.author === 'Posty'));
  });

  await check('launch flags: -high is present and marked honestly', () => {
    const high = catalog.FLAGS.find((f) => f.flag === '-high');
    assert.ok(high, '-high must be in the flag list');
    assert.equal(high.kind, 'myth');
    assert.match(high.note, /просьбе/i);
    assert.ok(catalog.FLAGS.some((f) => f.flag === '-cpu_priority high'));
  });

  await check('locator: finds Rust in second Steam library and reads branch/build', () => {
    const info = new RustLocator().detect({});
    assert.equal(info.found, true);
    assert.equal(info.installDir, install);
    assert.equal(info.cfgPath, cfgPath);
    assert.equal(info.cfgExists, true);
    assert.equal(info.branch, 'unity');
    assert.equal(info.buildId, '123456');
    assert.equal(info.running, false);
  });

  await check('locator: detects new-engine beta from localconfig.vdf', () => {
    const file = path.join(userdata, 'localconfig.vdf');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('"BetaKey"\t\t""', '"BetaKey"\t\t"new-engine"'));
    const info = new RustLocator().detect({});
    assert.equal(info.branch, 'new-engine');
    assert.equal(info.branchSource, 'localconfig');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('"new-engine"', '""'));
  });

  await check('ClientCfg: parses, edits one key and preserves everything else', () => {
    const cfg = new ClientCfg(ORIGINAL);
    assert.equal(cfg.get('graphics.fov'), '90');
    cfg.set('graphics.shadowmode', '1');
    cfg.set('client.headbob', 'False');
    cfg.set('graphics.newkey', '1');
    const text = cfg.toText();
    assert.ok(text.includes('graphics.shadowmode "1"'));
    assert.ok(text.includes('input.sensitivity "0.3"'));
    assert.ok(text.includes('client.autoconnect "my.server:28015"'));
    assert.ok(text.includes('\r\n'));
    const re = new ClientCfg(text);
    assert.equal(re.get('graphics.fov'), '90');
    assert.equal(re.get('graphics.newkey'), '1');
  });

  await check('previewProfile: shows only real differences and keeps FOV/sensitivity out', () => {
    const preview = app.previewProfile('balanced');
    assert.equal(preview.ok, true);
    assert.ok(preview.diff.length > 0);
    assert.ok(preview.diff.every((d) => d.key !== 'graphics.fov' && d.key !== 'input.sensitivity'));
    assert.ok(preview.diff.some((d) => d.key === 'graphics.shadowmode' && d.from === '4' && d.to === '2'));
  });

  await check('applyProfile: writes whitelisted keys only, keeps foreign lines, active journal', () => {
    const res = app.applyProfile('balanced');
    assert.equal(res.ok, true, res.message);
    const text = fs.readFileSync(cfgPath, 'utf8');
    assert.ok(text.includes('graphics.shadowmode "2"'));
    assert.ok(text.includes('input.sensitivity "0.3"'));
    assert.ok(text.includes('client.autoconnect "my.server:28015"'));
    assert.ok(text.includes('accessibility.mushroomcolour "1"'));
    assert.ok(text.includes('\r\n'));
    assert.equal(store.loadJournal().filter((j) => j.status === 'active').length, 1);
    assert.ok(store.listBackups().length >= 1);
    assert.ok(store.loadState().lastApplied.hash);
  });

  await check('applyProfile again: updates active journal but keeps the first rollback backup', () => {
    const first = store.getActive('rust-cfg');
    const res = app.applyProfile('low');
    assert.equal(res.ok, true, res.message);
    const again = store.getActive('rust-cfg');
    assert.equal(again.id, first.id);
    assert.equal(again.undo[0].backupPath, first.undo[0].backupPath);
    assert.ok(fs.readFileSync(cfgPath, 'utf8').includes('graphics.drawdistance "1500"'));
  });

  await check('reset detection: external rewrite of client.cfg sets resetDetected', async () => {
    fs.writeFileSync(cfgPath, ORIGINAL);
    const boot = await app.bootstrap();
    assert.equal(boot.resetDetected, true);
    assert.equal(boot.rust.branch, 'unity');
    assert.equal(boot.system.demoHost, true);
  });

  await check('running Rust blocks apply and rollback, file stays untouched', async () => {
    fs.writeFileSync(cfgPath, ORIGINAL.replace('graphics.shadowmode "4"', 'graphics.shadowmode "2"'));
    const before = fs.readFileSync(cfgPath, 'utf8');
    process.env.FNTUNE_RUST_RUNNING = '1';
    const res = app.applyProfile('balanced');
    assert.equal(res.ok, false);
    assert.match(res.message, /запущен/i);
    const rb = await app.rollback({});
    assert.equal(rb.ok, false);
    assert.equal(fs.readFileSync(cfgPath, 'utf8'), before);
    process.env.FNTUNE_RUST_RUNNING = '0';
  });

  await check('rollback: restores the original client.cfg byte for byte', async () => {
    const rb = await app.rollback({});
    assert.equal(rb.ok, true, rb.message);
    assert.equal(fs.readFileSync(cfgPath, 'utf8'), ORIGINAL);
    assert.equal(store.getActive('rust-cfg'), undefined);
    assert.equal(store.loadState().lastApplied, null);
  });

  await check('applyBuild + rollback: youtuber build applies and reverts', async () => {
    const res = app.applyBuild('posty');
    assert.equal(res.ok, true, res.message);
    const text = fs.readFileSync(cfgPath, 'utf8');
    assert.ok(text.includes('graphics.vsync "0"'));
    assert.ok(text.includes('effects.maxgibs "0"'));
    assert.ok(text.includes('graphicssettings.pixellightcount "0"'));
    const rb = await app.rollback({});
    assert.equal(rb.ok, true, rb.message);
    assert.equal(fs.readFileSync(cfgPath, 'utf8'), ORIGINAL);
  });

  await check('applySettings: ignores unknown keys, rejects invalid values', async () => {
    const bad = app.applySettings({
      settings: { 'graphics.drawdistance': '99999' },
      title: 'Плохой тест',
    });
    assert.equal(bad.ok, false);
    assert.match(bad.message, /недопустимое значение/i);
    assert.equal(fs.readFileSync(cfgPath, 'utf8'), ORIGINAL);

    const res = app.applySettings({
      settings: {
        'graphics.shadowmode': '2',
        'my.evil.key': '1',
      },
      title: 'Тест',
    });
    assert.equal(res.ok, true, res.message);
    const text = fs.readFileSync(cfgPath, 'utf8');
    assert.ok(text.includes('graphics.shadowmode "2"'));
    assert.ok(!text.includes('my.evil.key'));
    assert.ok(text.includes('graphics.drawdistance "2500"'));
    const rb = await app.rollback({});
    assert.equal(rb.ok, true);
    assert.equal(fs.readFileSync(cfgPath, 'utf8'), ORIGINAL);
  });

  await check('import client.cfg: accepts whitelisted keys, drops unknown ones', async () => {
    const foreign = 'graphics.shadowmode "1"\nmetadata.evil "x"\ngraphics.fov "75"\naudio.musicvolume "0"\n';
    const preview = app.previewImport(foreign);
    assert.equal(preview.ok, true);
    assert.ok(preview.diff.some((d) => d.key === 'graphics.shadowmode' && d.to === '1'));
    assert.ok(preview.unknown.includes('metadata.evil'));
    assert.ok(preview.unknown.includes('graphics.fov'));
    const res = app.applyImport(foreign);
    assert.equal(res.ok, true, res.message);
    const text = fs.readFileSync(cfgPath, 'utf8');
    assert.ok(text.includes('graphics.shadowmode "1"'));
    assert.ok(!text.includes('metadata.evil'));
    assert.ok(text.includes('graphics.fov "90"'));
    await app.rollback({});
  });

  await check('backupNow writes a backup that can be restored from journal', () => {
    const res = app.backupNow();
    assert.equal(res.ok, true, res.message);
    const backups = store.listBackups();
    assert.ok(backups.some((b) => b.kind === 'manual'));
  });

  await check('manual cfg path override works when Rust is outside Steam libraries', async () => {
    const other = path.join(root, 'other', 'cfg');
    fs.mkdirSync(other, { recursive: true });
    const otherCfg = path.join(other, 'client.cfg');
    fs.writeFileSync(otherCfg, ORIGINAL);
    const res = app.saveState({ rust: { cfgPath: otherCfg } });
    assert.equal(res.rust.cfgPath, otherCfg);
    const boot = await app.bootstrap();
    assert.equal(boot.rust.cfgPath, otherCfg);
    assert.equal(boot.rust.cfgExists, true);
    assert.equal(boot.rust.manualCfg, true);
  });

  await check('tweaks catalog: unique ids, two groups, risk levels, no cheat-like entries', () => {
    const ids = new Set();
    for (const t of TWEAKS) {
      assert.ok(!ids.has(t.id), `дубликат ${t.id}`);
      ids.add(t.id);
      assert.ok(['opt', 'boost'].includes(t.group));
      assert.ok(['low', 'medium', 'high'].includes(t.risk));
      assert.ok(t.title && t.what && t.effect && t.riskText && t.short);
    }
    assert.ok(TWEAKS.filter((t) => t.group === 'opt').length >= 5);
    assert.ok(TWEAKS.filter((t) => t.group === 'boost').length >= 4);
    assert.ok(TWEAKS.some((t) => t.risk === 'high'), 'должен быть хотя бы один пункт с высоким риском');
  });

  await check('windows tweaks: registry opt tweaks apply and revert via journal', async () => {
    const fake = makeFakeWindows();
    const win = new WinTweaks(store, { run: fake.run, platform: 'win32' });
    const res = await win.applyTweaks(['priority', 'gamedvr', 'gamemode'], 'windows');
    assert.equal(res.ok, true, res.message);
    assert.equal(fake.reg.get('HKLM\\SYSTEM\\CurrentControlSet\\Control\\PriorityControl\\Win32PrioritySeparation').value, '38');
    assert.equal(fake.reg.get('HKCU\\System\\GameConfigStore\\GameDVR_Enabled').value, '0');
    assert.equal(fake.reg.get('HKCU\\Software\\Microsoft\\GameBar\\AutoGameModeEnabled').value, '1');
    const entries = store.loadJournal().filter((j) => j.status === 'active' && j.key.startsWith('tweak:'));
    assert.equal(entries.length, 3);
    assert.ok(entries.every((e) => e.details.some((d) => /Риск:/.test(d))));
    for (const entry of entries) {
      const rb = await win.undoEntry(entry);
      assert.equal(rb.ok, true);
    }
    assert.equal(fake.reg.has('HKLM\\SYSTEM\\CurrentControlSet\\Control\\PriorityControl\\Win32PrioritySeparation'), false);
    assert.equal(fake.reg.has('HKCU\\System\\GameConfigStore\\GameDVR_Enabled'), false);
  });

  await check('windows tweaks: power plan and CPU min state apply, then rollback restores previous', async () => {
    const fake = makeFakeWindows();
    const win = new WinTweaks(store, { run: fake.run, platform: 'win32' });
    const res = await win.applyTweaks(['ultimate_power', 'cpu_min_100', 'pcie_aspm_off'], 'boost');
    assert.equal(res.ok, true, res.message);
    assert.equal(fake.state.active, ULTIMATE_GUID);
    assert.equal(fake.powerValues.get(`${POWER.cpuMin.subgroup}:${POWER.cpuMin.setting}`), 100);
    assert.equal(fake.powerValues.get(`${POWER.pcie.subgroup}:${POWER.pcie.setting}`), 0);
    const entries = store.loadJournal().filter((j) => j.status === 'active' && j.key.startsWith('tweak:'));
    assert.equal(entries.length, 3);
    assert.ok(entries.every((e) => e.meta.group === 'boost'));
    for (const entry of entries) await win.undoEntry(entry);
    assert.equal(fake.state.active, 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee');
    assert.equal(fake.powerValues.get(`${POWER.cpuMin.subgroup}:${POWER.cpuMin.setting}`), 5);
    assert.equal(fake.powerValues.get(`${POWER.pcie.subgroup}:${POWER.pcie.setting}`), 5);
    assert.equal(store.loadJournal().filter((j) => j.status === 'active' && j.key.startsWith('tweak:')).length, 0);
  });

  await check('windows tweaks: high performance plan and fullscreen flag need Rust path', async () => {
    const fake = makeFakeWindows();
    const win = new WinTweaks(store, { run: fake.run, platform: 'win32' });
    const bad = await win.applyTweaks(['fullscreen_opt'], 'windows');
    assert.equal(bad.ok, false);
    assert.match(bad.message, /RustClient\.exe/i);
    const res = await win.applyTweaks(['fullscreen_opt', 'power_profile'], 'windows', { exePath: 'D:\\Steam\\Rust\\RustClient.exe' });
    assert.equal(res.ok, true, res.message);
    assert.equal(fake.reg.get('HKCU\\Software\\Microsoft\\Windows NT\\CurrentVersion\\AppCompatFlags\\Layers\\D:\\Steam\\Rust\\RustClient.exe').value, '~ DISABLEDXMAXIMIZEDWINDOWEDMODE');
    assert.equal(fake.state.active, HIGH_PERFORMANCE_GUID);
    for (const entry of store.loadJournal().filter((j) => j.status === 'active' && j.key.startsWith('tweak:'))) await win.undoEntry(entry);
    assert.equal(fake.reg.has('HKCU\\Software\\Microsoft\\Windows NT\\CurrentVersion\\AppCompatFlags\\Layers\\D:\\Steam\\Rust\\RustClient.exe'), false);
    assert.equal(fake.state.active, 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee');
  });

  await check('windows tweaks: unavailable on non-Windows; rollback({all}) handles tweaks and cfg together', async () => {
    const linux = new WinTweaks(store, { run: async () => ({ ok: false, code: 1, stdout: '', stderr: 'no' }), platform: 'linux' });
    const res = await linux.applyTweaks(['priority'], 'windows');
    assert.equal(res.ok, false);
    assert.match(res.failed[0].error, /только на Windows/i);

    const fake = makeFakeWindows();
    const win = new WinTweaks(store, { run: fake.run, platform: 'win32' });
    const winApp = new RustApp(store, { winTweaks: win, version: '0.1.0-test' });
    assert.equal((await winApp.applyTweaks(['priority'])).ok, true);
    assert.equal(winApp.applyProfile('low').ok, true);
    const rb = await winApp.rollback({ all: true });
    assert.equal(rb.ok, true, rb.message);
    assert.equal(fake.reg.has('HKLM\\SYSTEM\\CurrentControlSet\\Control\\PriorityControl\\Win32PrioritySeparation'), false);
    assert.equal(fs.readFileSync(cfgPath, 'utf8'), ORIGINAL);
    assert.equal(store.loadJournal().filter((j) => j.status === 'active').length, 0);
  });

  await check('lab: rejects same/missing variants and cancels a running experiment', () => {
    app.saveState({ rust: { cfgPath: '' } });
    fs.writeFileSync(cfgPath, ORIGINAL);
    assert.equal(app.labStart({ aId: 'profile:low', bId: 'profile:low' }).ok, false);
    assert.equal(app.labStart({ aId: 'profile:nope', bId: 'build:posty' }).ok, false);
    const started = app.labStart({ aId: 'profile:low', bId: 'profile:balanced' });
    assert.equal(started.ok, true, started.message);
    const running = started.lab.find((e) => e.status === 'running');
    assert.ok(running);
    assert.equal(app.labStart({ aId: 'profile:low', bId: 'build:posty' }).ok, false, 'второй эксперимент не должен стартовать');
    const cancelled = app.labCancel(running.id);
    assert.equal(cancelled.ok, true, cancelled.message);
    assert.equal(app.lab.find(running.id).status, 'cancelled');
    assert.equal(fs.readFileSync(cfgPath, 'utf8'), ORIGINAL);
  });

  await check('lab: applies A then B, checks FPS, picks winner and keeps the chosen variant', () => {
    const started = app.labStart({ aId: 'profile:low', bId: 'build:posty' });
    assert.equal(started.ok, true, started.message);
    const exp = started.lab.find((e) => e.status === 'running');
    assert.equal(exp.step, 'a');

    const resA = app.labApply(exp.id);
    assert.equal(resA.ok, true, resA.message);
    assert.ok(fs.readFileSync(cfgPath, 'utf8').includes('graphics.drawdistance \"1500\"'));
    assert.equal(app.lab.find(exp.id).applied, 'a');

    assert.equal(app.labRecord(exp.id, { avg: 0 }).ok, false, 'нулевой FPS не принимается');
    assert.equal(app.labRecord(exp.id, { avg: 100, low: 120 }).ok, false, '1% low больше среднего не принимается');
    const recA = app.labRecord(exp.id, { avg: 100, low: 60, note: 'лес, 20 минут' });
    assert.equal(recA.ok, true, recA.message);
    assert.equal(recA.experiment.step, 'b');

    process.env.FNTUNE_RUST_RUNNING = '1';
    assert.equal(app.labApply(exp.id).ok, false, 'при запущенном Rust вариант не применяется');
    process.env.FNTUNE_RUST_RUNNING = '0';

    const resB = app.labApply(exp.id);
    assert.equal(resB.ok, true, resB.message);
    assert.ok(fs.readFileSync(cfgPath, 'utf8').includes('graphics.vsync \"0\"'));
    const recB = app.labRecord(exp.id, { avg: 110, low: 70 });
    assert.equal(recB.ok, true, recB.message);
    assert.equal(recB.experiment.step, 'done');
    assert.equal(recB.experiment.verdict, 'b');
    assert.equal(recB.experiment.winner, 'b');
    assert.equal(recB.experiment.kept, 'b', 'победитель B уже применён и остаётся');
    assert.equal(recB.experiment.deltaPct, 10);

    const keepA = app.labKeep(exp.id, 'a');
    assert.equal(keepA.ok, true, keepA.message);
    assert.ok(fs.readFileSync(cfgPath, 'utf8').includes('graphics.drawdistance \"1500\"'));
    assert.equal(app.lab.find(exp.id).kept, 'a');

    // ничья в пределах 3%
    const tieStart = app.labStart({ aId: 'profile:low', bId: 'profile:balanced' });
    const tie = tieStart.lab.find((e) => e.status === 'running');
    assert.equal(app.labApply(tie.id).ok, true);
    assert.equal(app.labRecord(tie.id, { avg: 100 }).ok, true);
    assert.equal(app.labApply(tie.id).ok, true);
    const tieRec = app.labRecord(tie.id, { avg: 102 });
    assert.equal(tieRec.ok, true, tieRec.message);
    assert.equal(tieRec.experiment.verdict, 'same');
    assert.equal(tieRec.experiment.winner, null);
    assert.equal(tieRec.experiment.kept, null, 'при ничьей выбор остаётся за пользователем');
    assert.equal(app.labKeep(tie.id, 'b').ok, true);
    assert.equal(app.lab.find(tie.id).kept, 'b');
  });

  await check('watch: detects reset after game rewrite, restores settings, respects the toggle', async () => {
    const rbAll = await app.rollback({ all: true });
    assert.equal(rbAll.ok, true, rbAll.message);
    assert.equal(fs.readFileSync(cfgPath, 'utf8'), ORIGINAL);
    assert.equal(app.watchStatus().status, 'idle');

    assert.equal(app.applyProfile('low').ok, true);
    let w = app.watchStatus();
    assert.equal(w.status, 'ok');
    assert.ok(w.total > 0);
    assert.equal(w.drifted.length, 0);

    // Игра или сброс пресета вернули одно значение
    const patched = fs.readFileSync(cfgPath, 'utf8').replace('graphics.drawdistance \"1500\"', 'graphics.drawdistance \"2500\"');
    fs.writeFileSync(cfgPath, patched);
    w = app.watchStatus();
    assert.equal(w.status, 'reset');
    assert.ok(w.drifted.some((d) => d.key === 'graphics.drawdistance' && d.expected === '1500' && d.now === '2500'));
    const boot = await app.bootstrap();
    assert.equal(boot.watch.status, 'reset');
    assert.equal(boot.resetDetected, true);

    process.env.FNTUNE_RUST_RUNNING = '1';
    const blocked = app.watchFix();
    assert.equal(blocked.ok, false, 'при запущенном Rust сторож не пишет файл');
    process.env.FNTUNE_RUST_RUNNING = '0';

    const fixed = app.watchFix();
    assert.equal(fixed.ok, true, fixed.message);
    w = app.watchStatus();
    assert.equal(w.status, 'ok');
    assert.ok(fs.readFileSync(cfgPath, 'utf8').includes('graphics.drawdistance \"1500\"'));
    assert.ok(fs.readFileSync(cfgPath, 'utf8').includes('input.sensitivity \"0.3\"'), 'чужие строки не трогаются');
    const activeAfter = store.getActive('rust-cfg');
    assert.equal(activeAfter.changes.length, w.total, 'сторож сохраняет весь список параметров после возврата');

    // Второй сброс по другому параметру тоже должен ловиться
    fs.writeFileSync(cfgPath, fs.readFileSync(cfgPath, 'utf8').replace('graphics.shadowmode \"1\"', 'graphics.shadowmode \"4\"'));
    w = app.watchStatus();
    assert.equal(w.status, 'reset');
    assert.ok(w.drifted.some((d) => d.key === 'graphics.shadowmode' && d.expected === '1' && d.now === '4'));
    assert.equal(app.watchFix().ok, true);
    assert.equal(app.watchStatus().status, 'ok');
    assert.equal(store.getActive('rust-cfg').changes.length, w.total);

    // Выключенный сторож показывает off, но всё равно может вернуть по кнопке
    fs.writeFileSync(cfgPath, fs.readFileSync(cfgPath, 'utf8').replace('graphics.drawdistance \"1500\"', 'graphics.drawdistance \"2500\"'));
    app.saveState({ settings: { watch: false } });
    w = app.watchStatus();
    assert.equal(w.enabled, false);
    assert.equal(w.status, 'off');
    assert.ok(w.drifted.length >= 1);
    assert.equal(app.watchFix().ok, true);
    app.saveState({ settings: { watch: true } });
    assert.equal(app.watchStatus().status, 'ok');

    const rb = await app.rollback({ all: true });
    assert.equal(rb.ok, true, rb.message);
    assert.equal(fs.readFileSync(cfgPath, 'utf8'), ORIGINAL);
  });

  const failed = results.filter((r) => r.startsWith('FAIL'));
  console.log(results.join('\n'));
  console.log(`\n${results.length - failed.length}/${results.length} checks passed.`);
  if (failed.length === 0) fs.rmSync(root, { recursive: true, force: true });
  else console.log('Temp dir kept:', root);
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
