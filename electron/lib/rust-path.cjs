const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const APP_ID = '252490';

function parseVdfPathList(text) {
  const out = [];
  const re = /"path"\s+"((?:[^"\\]|\\.)+)"/gi;
  let m;
  while ((m = re.exec(text))) {
    out.push(m[1].replace(/\\\\/g, '\\'));
  }
  return out;
}

function parseManifest(text) {
  const get = (name) => {
    const m = new RegExp(`"${name}"\\s+"([^"]*)"`, 'i').exec(text);
    return m ? m[1] : '';
  };
  return {
    buildId: get('buildid'),
    installDir: get('installdir') || 'Rust',
    betaKey: get('betakey') || get('BetaKey') || '',
  };
}

/** Finds Rust through Steam libraries and detects the branch (unity / new-engine). */
class RustLocator {
  constructor({ env = process.env, platform = process.platform } = {}) {
    this.env = env;
    this.platform = platform;
  }

  readRegistrySteamPath() {
    if (this.platform !== 'win32') return '';
    try {
      const out = execFileSync('reg', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'], {
        encoding: 'utf8',
        windowsHide: true,
        timeout: 3000,
      });
      const m = /SteamPath\s+REG_SZ\s+(.+)/i.exec(out);
      return m ? m[1].trim().replace(/\//g, '\\') : '';
    } catch {
      return '';
    }
  }

  findSteamPath(override = '') {
    const candidates = [];
    if (override) candidates.push(override);
    if (this.env.FNTUNE_RUST_STEAM) candidates.push(this.env.FNTUNE_RUST_STEAM);
    const reg = this.readRegistrySteamPath();
    if (reg) candidates.push(reg);
    if (this.platform === 'win32') {
      const pf = this.env.ProgramFiles || 'C:\\Program Files';
      const pf86 = this.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
      candidates.push(path.join(pf86, 'Steam'), path.join(pf, 'Steam'));
      if (this.env.SystemDrive) candidates.push(path.join(this.env.SystemDrive, 'Steam'));
    }
    for (const c of candidates) {
      if (c && fs.existsSync(path.join(c, 'steamapps'))) return c;
    }
    return candidates.find((c) => c && fs.existsSync(c)) || '';
  }

  getLibraries(steamPath) {
    const libs = [];
    if (!steamPath) return libs;
    libs.push(steamPath);
    const vdf = path.join(steamPath, 'steamapps', 'libraryfolders.vdf');
    try {
      for (const p of parseVdfPathList(fs.readFileSync(vdf, 'utf8'))) {
        if (p && !libs.includes(p)) libs.push(p);
      }
    } catch {
      // нет libraryfolders.vdf — остаётся только основная папка
    }
    return libs;
  }

  detectBranch(steamPath, manifestBetaKey) {
    if (this.env.FNTUNE_RUST_BRANCH) {
      return { branch: this.env.FNTUNE_RUST_BRANCH === 'new-engine' ? 'new-engine' : 'unity', branchSource: 'env' };
    }
    const key = String(manifestBetaKey || '').toLowerCase();
    if (key.includes('new-engine')) return { branch: 'new-engine', branchSource: 'manifest' };
    if (steamPath) {
      const userdata = path.join(steamPath, 'userdata');
      try {
        for (const user of fs.readdirSync(userdata)) {
          const file = path.join(userdata, user, 'config', 'localconfig.vdf');
          if (!fs.existsSync(file)) continue;
          const text = fs.readFileSync(file, 'utf8');
          const idx = text.indexOf(`"${APP_ID}"`);
          if (idx < 0) continue;
          const block = text.slice(idx, idx + 4000);
          const m = /"BetaKey"\s+"([^"]*)"/i.exec(block);
          if (m) {
            return {
              branch: m[1].toLowerCase().includes('new-engine') ? 'new-engine' : 'unity',
              branchSource: 'localconfig',
            };
          }
        }
      } catch {
        // ignore
      }
    }
    return { branch: 'unity', branchSource: 'default' };
  }

  isRunning() {
    if (this.env.FNTUNE_RUST_RUNNING === '1') return true;
    if (this.env.FNTUNE_RUST_RUNNING === '0') return false;
    try {
      if (this.platform === 'win32') {
        for (const exe of ['RustClient.exe', 'Rust.exe']) {
          const out = execFileSync('tasklist', ['/FI', `IMAGENAME eq ${exe}`, '/NH'], {
            encoding: 'utf8',
            windowsHide: true,
            timeout: 4000,
          });
          if (out.toLowerCase().includes(exe.toLowerCase())) return true;
        }
        return false;
      }
      const out = execFileSync('pgrep', ['-f', 'RustClient'], { encoding: 'utf8', timeout: 1500 });
      return Boolean(out.trim());
    } catch {
      return false;
    }
  }

  detect(override = {}) {
    const steamPath = this.findSteamPath(override.steamDir || '');
    const running = this.isRunning();
    let install = null;
    for (const lib of this.getLibraries(steamPath)) {
      const manifestPath = path.join(lib, 'steamapps', `appmanifest_${APP_ID}.acf`);
      if (!fs.existsSync(manifestPath)) continue;
      let text = '';
      try {
        text = fs.readFileSync(manifestPath, 'utf8');
      } catch {
        continue;
      }
      const manifest = parseManifest(text);
      const dir = path.join(lib, 'steamapps', 'common', manifest.installDir);
      if (!fs.existsSync(dir)) continue;
      install = { dir, manifest, library: lib };
      break;
    }

    // Ручной путь к client.cfg (если Rust стоит не в стандартной библиотеке Steam).
    let manualCfg = override.cfgPath || this.env.FNTUNE_RUST_CFG || '';
    let cfgPath = '';
    let installDir = install ? install.dir : '';
    if (manualCfg && fs.existsSync(manualCfg)) {
      cfgPath = manualCfg;
      if (!installDir) installDir = path.dirname(path.dirname(manualCfg));
    } else if (installDir) {
      cfgPath = path.join(installDir, 'cfg', 'client.cfg');
    }

    const exePath = installDir
      ? ['RustClient.exe', 'Rust.exe'].map((n) => path.join(installDir, n)).find((p) => fs.existsSync(p)) || path.join(installDir, 'RustClient.exe')
      : '';
    const branchInfo = this.detectBranch(steamPath, install ? install.manifest.betaKey : '');
    return {
      found: Boolean(installDir && fs.existsSync(installDir)),
      steamPath,
      library: install ? install.library : '',
      installDir,
      exePath,
      cfgPath,
      cfgExists: Boolean(cfgPath && fs.existsSync(cfgPath)),
      branch: branchInfo.branch,
      branchSource: branchInfo.branchSource,
      buildId: install ? install.manifest.buildId : '',
      running,
      manualCfg: Boolean(manualCfg && fs.existsSync(manualCfg)),
      message: installDir
        ? ''
        : 'Rust не найден. Если игра стоит на другом диске, добавь папку в Steam или укажи путь к client.cfg вручную.',
    };
  }
}

module.exports = { RustLocator, parseVdfPathList, parseManifest };
