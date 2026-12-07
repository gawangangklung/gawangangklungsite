const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const webDir = path.join(root, 'web');

const filesToCopy = [
    'index.html',
    'notasiangka.html',
    'midi-import.js',
    'manifest.json',
    'sw.js',
    'icon.jpg'
];

const dirsToCopy = [
    'audio',
    'vendor'
];

fs.rmSync(webDir, { recursive: true, force: true });
fs.mkdirSync(webDir, { recursive: true });

for (const file of filesToCopy) {
    fs.copyFileSync(path.join(root, file), path.join(webDir, file));
}

for (const dir of dirsToCopy) {
    fs.cpSync(path.join(root, dir), path.join(webDir, dir), { recursive: true });
}

const audioDir = path.join(root, 'audio');
if (fs.existsSync(audioDir)) {
    for (const entry of fs.readdirSync(audioDir, { withFileTypes: true })) {
        if (!entry.isFile()) continue;
        const src = path.join(audioDir, entry.name);
        const dest = path.join(webDir, entry.name);
        fs.copyFileSync(src, dest);
    }
}

console.log('Web assets siap untuk Capacitor di folder: web/');
