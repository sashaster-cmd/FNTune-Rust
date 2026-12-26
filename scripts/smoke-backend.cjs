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

const app = new RustApp(store, { version: '0.1.0-test' });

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

  await check('running Rust blocks apply and rollback, file stays untouched', () => {
    fs.writeFileSync(cfgPath, ORIGINAL.replace('graphics.shadowmode "4"', 'graphics.shadowmode "2"'));
    const before = fs.readFileSync(cfgPath, 'utf8');
    process.env.FNTUNE_RUST_RUNNING = '1';
    const res = app.applyProfile('balanced');
    assert.equal(res.ok, false);
    assert.match(res.message, /запущен/i);
    const rb = app.rollback({});
    assert.equal(rb.ok, false);
    assert.equal(fs.readFileSync(cfgPath, 'utf8'), before);
    process.env.FNTUNE_RUST_RUNNING = '0';
  });

  await check('rollback: restores the original client.cfg byte for byte', () => {
    const rb = app.rollback({});
    assert.equal(rb.ok, true, rb.message);
    assert.equal(fs.readFileSync(cfgPath, 'utf8'), ORIGINAL);
    assert.equal(store.getActive('rust-cfg'), undefined);
    assert.equal(store.loadState().lastApplied, null);
  });

  await check('applyBuild + rollback: youtuber build applies and reverts', () => {
    const res = app.applyBuild('posty');
    assert.equal(res.ok, true, res.message);
    const text = fs.readFileSync(cfgPath, 'utf8');
    assert.ok(text.includes('graphics.vsync "0"'));
    assert.ok(text.includes('effects.maxgibs "0"'));
    assert.ok(text.includes('graphicssettings.pixellightcount "0"'));
    const rb = app.rollback({});
    assert.equal(rb.ok, true, rb.message);
    assert.equal(fs.readFileSync(cfgPath, 'utf8'), ORIGINAL);
  });

  await check('applySettings: ignores unknown keys, rejects invalid values', () => {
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
    const rb = app.rollback({});
    assert.equal(rb.ok, true);
    assert.equal(fs.readFileSync(cfgPath, 'utf8'), ORIGINAL);
  });

  await check('import client.cfg: accepts whitelisted keys, drops unknown ones', () => {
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
    app.rollback({});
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

  const failed = results.filter((r) => r.startsWith('FAIL'));
  console.log(results.join('\n'));
  console.log(`\n${results.length - failed.length}/${results.length} checks passed.`);
  if (failed.length === 0) fs.rmSync(root, { recursive: true, force: true });
  else console.log('Temp dir kept:', root);
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
