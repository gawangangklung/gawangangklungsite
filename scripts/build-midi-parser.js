const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(require.resolve('midi-file/lib/midi-parser'), 'utf8');
const license = fs.readFileSync(require.resolve('midi-file/LICENSE.md'), 'utf8');
const bundle = `(function () {\nvar module = { exports: {} };\n${source}\nwindow.parseMidiFile = module.exports;\n}());\n`;

for (const directory of ['vendor']) {
    fs.writeFileSync(path.join(root, directory, 'midi-parser.js'), bundle);
    fs.writeFileSync(path.join(root, directory, 'midi-file-LICENSE.md'), license);
}
