'use strict';
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
// Mevcut Render servisinde npm install veya npm ci yeterli.
if (process.env.RENDER === 'true' || process.env.RENDER_SERVICE_ID || process.argv.includes('--media')) {
  const dest = path.join(__dirname, '.media');
  const env = { ...process.env, PYTHONPATH: dest };
  const options = { env, windowsHide: true, stdio: 'inherit', timeout: 120000 };
  const verify = () =>
    fs.existsSync(path.join(dest, 'yt_dlp')) &&
    spawnSync('python3', ['-m', 'yt_dlp', '--version'], options).status === 0;
  // Render önbelleğindeki eski sürüm yeni YouTube değişikliklerini desteklemeyebilir.
  if (process.env.npm_lifecycle_event === 'postinstall' || !verify()) {
    const install = spawnSync(
      'python3',
      [
        '-m',
        'pip',
        'install',
        '--disable-pip-version-check',
        '--no-input',
        '--upgrade',
        '--target',
        dest,
        'yt-dlp[default]',
      ],
      options,
    );
    if (install.status !== 0 || !verify()) {
      console.warn(
        'yt-dlp yüklenemedi. YouTube kullanılamayabilir. Discord ses dosyaları kullanılabilir.',
      );
    }
  }
}
