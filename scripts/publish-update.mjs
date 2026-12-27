// Публикация сборки FNTune Rust в GitHub Releases (sashaster-cmd/FNTune-Rust).
// Запуск: GITHUB_TOKEN=<токен> node scripts/publish-update.mjs
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

function gitBlobSha(buf) {
  return crypto.createHash('sha1').update(`blob ${buf.length}\0`).update(buf).digest('hex');
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const owner = 'sashaster-cmd';
const repo = 'FNTune-Rust';
const token = process.env.GITHUB_TOKEN;
if (!token) {
  console.error('Нет переменной GITHUB_TOKEN. Сохрани токен в Freebuff: Settings → Project settings → Secrets, имя GITHUB_TOKEN.');
  process.exit(2);
}

const apiBase = 'https://api.github.com';
const headers = {
  Authorization: `Bearer ${token}`,
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28',
  'User-Agent': 'fntune-rust-release-script',
};

async function api(url, options = {}) {
  const res = await fetch(url, { ...options, headers: { ...headers, ...(options.headers || {}) } });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: res.status, ok: res.ok, data };
}

const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const version = pkg.version;
const tag = `v${version}`;
const releaseDir = path.join(root, 'release');
const zipName = `FNTune-Rust-${version}-win-x64-portable.zip`;
const zipPath = path.join(releaseDir, zipName);
if (!fs.existsSync(zipPath)) {
  console.error('Нет файла сборки:', zipPath, '— сначала запусти npm run package.');
  process.exit(1);
}

// Создаём отдельный репозиторий, если его ещё нет.
const repoCheck = await api(`${apiBase}/repos/${owner}/${repo}`);
if (repoCheck.status === 404) {
  const created = await api(`${apiBase}/user/repos`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: repo,
      description: 'FNTune Rust — графика, профили, сборки и параметры запуска Rust для Windows',
      private: false,
      has_issues: true,
    }),
  });
  if (!created.ok) {
    console.error('Не удалось создать репозиторий:', created.status, created.data && (created.data.message || created.data));
    process.exit(1);
  }
  console.log(`Создан репозиторий: https://github.com/${owner}/${repo}`);
} else if (!repoCheck.ok) {
  console.error('Не удалось проверить репозиторий:', repoCheck.status, repoCheck.data && (repoCheck.data.message || repoCheck.data));
  process.exit(1);
}

// Загружаем исходники в репозиторий (ветка main), если они ещё не загружены.
async function uploadSources() {
  const skipDirs = new Set(['node_modules', 'dist', 'release', 'shots', '.git']);
  const files = [];
  const walk = (dir, rel) => {
    for (const name of fs.readdirSync(dir)) {
      if (skipDirs.has(name) || name.endsWith('.log')) continue;
      const full = path.join(dir, name);
      const relPath = rel ? `${rel}/${name}` : name;
      const stat = fs.statSync(full);
      if (stat.isDirectory()) walk(full, relPath);
      else files.push({ full, relPath });
    }
  };
  walk(root, '');

  const refRes = await api(`${apiBase}/repos/${owner}/${repo}/git/ref/heads/main`);
  let existingSha = refRes.ok && refRes.data && refRes.data.object ? refRes.data.object.sha : null;
  let baseTree = null;
  let parents = [];
  const existingBlobs = new Map();

  // Пустой репозиторий: GitHub не даёт создать дерево, пока нет первого коммита.
  if (!existingSha) {
    const readme64 = fs.readFileSync(path.join(root, 'README.md')).toString('base64');
    const init = await api(`${apiBase}/repos/${owner}/${repo}/contents/README.md`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: `FNTune Rust ${version}: начало`, content: readme64 }),
    });
    if (!init.ok) {
      console.error('Не удалось создать первый файл:', init.status, init.data && (init.data.message || init.data));
      process.exit(1);
    }
    const ref2 = await api(`${apiBase}/repos/${owner}/${repo}/git/ref/heads/main`);
    existingSha = ref2.ok && ref2.data && ref2.data.object ? ref2.data.object.sha : null;
  }

  if (existingSha) {
    const commit = await api(`${apiBase}/repos/${owner}/${repo}/git/commits/${existingSha}`);
    if (commit.ok && commit.data) {
      baseTree = commit.data.tree.sha;
      parents = [existingSha];
    }
    const tree = await api(`${apiBase}/repos/${owner}/${repo}/git/trees/${existingSha}?recursive=1`);
    if (tree.ok && Array.isArray(tree.data.tree)) {
      for (const t of tree.data.tree) {
        if (t.type === 'blob') existingBlobs.set(t.path, t.sha);
      }
    }
  }

  const treeEntries = [];
  for (const f of files) {
    const buf = fs.readFileSync(f.full);
    // Файл не менялся с прошлой загрузки — пропускаем.
    if (existingBlobs.get(f.relPath) === gitBlobSha(buf)) continue;
    const isBinary = buf.includes(0);
    if (isBinary) {
      const blob = await api(`${apiBase}/repos/${owner}/${repo}/git/blobs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: buf.toString('base64'), encoding: 'base64' }),
      });
      if (!blob.ok) continue;
      treeEntries.push({ path: f.relPath, mode: '100644', type: 'blob', sha: blob.data.sha });
    } else {
      treeEntries.push({ path: f.relPath, mode: '100644', type: 'blob', content: buf.toString('utf8') });
    }
  }
  if (treeEntries.length === 0) {
    console.log('Исходники не изменились.');
    return;
  }
  const treeRes = await api(`${apiBase}/repos/${owner}/${repo}/git/trees`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ base_tree: baseTree || undefined, tree: treeEntries }),
  });
  if (!treeRes.ok) {
    console.error('Не удалось создать дерево файлов:', treeRes.status, treeRes.data && (treeRes.data.message || treeRes.data));
    process.exit(1);
  }
  const commitRes = await api(`${apiBase}/repos/${owner}/${repo}/git/commits`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: `FNTune Rust ${version}: исходники`,
      tree: treeRes.data.sha,
      parents,
    }),
  });
  if (!commitRes.ok) {
    console.error('Не удалось создать коммит:', commitRes.status, commitRes.data && (commitRes.data.message || commitRes.data));
    process.exit(1);
  }
  if (existingSha) {
    const upd = await api(`${apiBase}/repos/${owner}/${repo}/git/refs/heads/main`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sha: commitRes.data.sha, force: false }),
    });
    if (!upd.ok) {
      console.error('Не удалось обновить ветку main:', upd.status, upd.data && (upd.data.message || upd.data));
      process.exit(1);
    }
  } else {
    const createdRef = await api(`${apiBase}/repos/${owner}/${repo}/git/refs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ref: 'refs/heads/main', sha: commitRes.data.sha }),
    });
    if (!createdRef.ok) {
      console.error('Не удалось создать ветку main:', createdRef.status, createdRef.data && (createdRef.data.message || createdRef.data));
      process.exit(1);
    }
  }
  console.log(`Исходники загружены: ${treeEntries.length} файлов`);
}

await uploadSources();

const notesPath = path.join(root, 'RELEASE.md');
const body = fs.existsSync(notesPath) ? fs.readFileSync(notesPath, 'utf8') : undefined;

let release = await api(`${apiBase}/repos/${owner}/${repo}/releases/tags/${tag}`);
if (release.status === 404) {
  const created = await api(`${apiBase}/repos/${owner}/${repo}/releases`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      tag_name: tag,
      name: `FNTune Rust ${version}`,
      body: body || `FNTune Rust ${version}`,
      draft: false,
      prerelease: false,
    }),
  });
  if (!created.ok) {
    console.error('Не удалось создать релиз:', created.status, created.data && (created.data.message || created.data));
    process.exit(1);
  }
  release = created;
} else if (!release.ok) {
  console.error('Не удалось получить релиз:', release.status, release.data && (release.data.message || release.data));
  process.exit(1);
} else if (body) {
  const updated = await api(`${apiBase}/repos/${owner}/${repo}/releases/${release.data.id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: `FNTune Rust ${version}`, body }),
  });
  if (!updated.ok) {
    console.error('Не удалось обновить описание релиза:', updated.status, updated.data && (updated.data.message || updated.data));
    process.exit(1);
  }
  release = updated;
}

const releaseId = release.data.id;
const existing = Array.isArray(release.data.assets) ? release.data.assets : [];
for (const old of existing) {
  if (old.name === zipName) {
    const del = await api(`${apiBase}/repos/${owner}/${repo}/releases/assets/${old.id}`, { method: 'DELETE' });
    if (!del.ok && del.status !== 404) {
      console.error('Не удалось удалить старый файл', old.name, del.status);
      process.exit(1);
    }
  }
}

const buf = fs.readFileSync(zipPath);
const uploadUrl = `https://uploads.github.com/repos/${owner}/${repo}/releases/${releaseId}/assets?name=${encodeURIComponent(zipName)}`;
const res = await fetch(uploadUrl, {
  method: 'POST',
  headers: {
    ...headers,
    'Content-Type': 'application/octet-stream',
    'Content-Length': String(buf.length),
  },
  body: buf,
});
const text = await res.text();
if (!res.ok) {
  console.error('Ошибка загрузки', zipName, res.status, text.slice(0, 300));
  process.exit(1);
}
console.log(`Загружено: ${zipName} (${(buf.length / 1024 / 1024).toFixed(1)} МБ)`);
console.log(`Готово: https://github.com/${owner}/${repo}/releases/tag/${tag}`);
