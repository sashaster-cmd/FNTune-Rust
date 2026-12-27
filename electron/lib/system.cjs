const os = require('node:os');
const { execFileSync } = require('node:child_process');

function runPowerShell(script) {
  try {
    return execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 9000,
    }).trim();
  } catch {
    return '';
  }
}

async function getSystemInfo() {
  const platform = process.platform;
  const cpus = os.cpus();
  let cpu = (cpus[0] && cpus[0].model) || 'Неизвестный процессор';
  let gpu = '';
  let vramMb = 0;
  let osName = `${os.type()} ${os.release()}`;
  const ramGb = Math.round((os.totalmem() / 1024 ** 3) * 10) / 10;

  if (platform === 'win32') {
    const raw = runPowerShell(
      "$ErrorActionPreference='SilentlyContinue';" +
        '$c=(Get-CimInstance Win32_Processor | Select-Object -First 1 -ExpandProperty Name);' +
        '$g=@(Get-CimInstance Win32_VideoController | Select-Object Name,AdapterRAM);' +
        '$o=(Get-CimInstance Win32_OperatingSystem | Select-Object -ExpandProperty Caption);' +
        '[pscustomobject]@{cpu=$c;gpus=$g;os=$o} | ConvertTo-Json -Compress -Depth 3',
    );
    try {
      const data = JSON.parse(raw);
      if (data.cpu) cpu = String(data.cpu).trim();
      if (data.os) osName = String(data.os).trim();
      const list = Array.isArray(data.gpus) ? data.gpus : data.gpus ? [data.gpus] : [];
      const primary =
        list.find((g) => !/basic display|remote|virtual/i.test(String((g && g.Name) || ''))) || list[0];
      if (primary) {
        gpu = String(primary.Name || '').trim();
        const bytes = Number(primary.AdapterRAM || 0);
        // WMI отдаёт неточный объём для карт больше 4 ГБ — это ориентир, не точное значение.
        if (bytes > 0) vramMb = Math.round(bytes / 1048576);
      }
    } catch {
      // оставляем данные из os.cpus / os.totalmem
    }
  } else if (platform === 'darwin') {
    osName = `macOS ${os.release()}`;
    try {
      gpu = execFileSync('sysctl', ['-n', 'machdep.cpu.brand_string'], { encoding: 'utf8', timeout: 1500 }).trim() || '';
      gpu = '';
    } catch {
      gpu = '';
    }
  }

  let plan = '';
  if (platform === 'win32') {
    try {
      const out = execFileSync('powercfg', ['/getactivescheme'], { encoding: 'utf8', windowsHide: true, timeout: 5000 });
      const m = /\(([^()]+)\)/.exec(String(out));
      plan = m ? m[1].trim() : '';
    } catch {
      plan = '';
    }
  }

  return {
    platform,
    os: osName,
    cpu,
    gpu: gpu || (platform === 'win32' ? 'Видеокарта не определена' : 'Демо-видеокарта (не Windows)'),
    vramMb,
    ramGb,
    plan,
    demoHost: platform !== 'win32',
  };
}

module.exports = { getSystemInfo };
