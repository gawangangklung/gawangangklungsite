const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const editors = [
    'notasiangka.html',
    path.join('app', 'src', 'main', 'assets', 'notasiangka.html')
];

function loadEditor(filename) {
    const html = fs.readFileSync(path.join(root, filename), 'utf8');
    const start = html.lastIndexOf('<script>') + '<script>'.length;
    const end = html.lastIndexOf('// --- INIT ---');
    assert.ok(start >= '<script>'.length && end > start);
    const classes = new Set();
    const attributes = {};
    const notices = [];
    const octaveButton = {
        title: 'Pilih tingkat oktaf',
        classList: {
            toggle(name, enabled) {
                if (enabled) classes.add(name);
                else classes.delete(name);
            }
        },
        setAttribute(name, value) {
            attributes[name] = value;
        }
    };
    const notice = { classList: { toggle() {}, add() {} } };
    const context = vm.createContext({
        TextEncoder,
        document: {
            getElementById(id) {
                if (id === 'modOctBtn') return octaveButton;
                if (id === 'appNotice') return notice;
                return { classList: { contains: () => false } };
            }
        }
    });
    vm.runInContext(html.slice(start, end), context);
    vm.runInContext(`
        state = createNewProjectState();
        activeTrackId = 2;
        selectedBarIdx = 0;
        selectedBeatIdx = 0;
        currentSubdivision = 1;
        subCursor = 0;
        renderAll = () => {};
        renderScore = () => {};
        hideAllPopups = () => {};
        previewSingleNote = () => {};
        showAppNotice = message => notices.push(message);
    `, context);
    return {
        run: code => vm.runInContext(code, context),
        classes,
        attributes,
        octaveButton,
        notices
    };
}

for (const editor of editors) {
    test(`${editor}: pilihan oktaf terkunci setelah nada dimasukkan dan semua tingkat berlaku`, () => {
        const { run, classes, attributes, octaveButton, notices } = loadEditor(editor);
        const selected = JSON.parse(run(`
            cycleOctave();
            JSON.stringify({
                octave: keyboardOctave,
                selectedOctave: getNoteOctave(getCurrentBeat(), 0),
                title: document.getElementById('modOctBtn').title
            });
        `));
        assert.deepEqual(selected, {
            octave: '.',
            selectedOctave: '.',
            title: 'Pilih tingkat oktaf'
        });
        assert.equal(classes.has('active'), false);
        assert.equal(attributes['aria-pressed'], 'false');
        assert.deepEqual(notices, []);

        run(`inputNote('1');`);
        assert.equal(classes.has('active'), true);
        assert.equal(attributes['aria-pressed'], 'true');
        assert.equal(octaveButton.title, 'Pilih tingkat oktaf');

        const result = JSON.parse(run(`
            inputNote('2');
            cycleOctave();
            inputNote('3');
            inputNote('4');
            cycleOctave();
            inputNote('5');
            inputNote('6');
            cycleOctave();
            inputNote('7');
            inputNote('1');
            cycleOctave();
            inputNote('2');
            JSON.stringify(state.bars.flatMap(bar => bar.tracksData[2]).slice(0, 11).map(beat =>
                getNoteOctave(beat, 0)
            ));
        `));

        assert.deepEqual(result, ['.', '.', '..', '..', ',', ',', ',,', ',,', '', '', '']);
        assert.equal(classes.has('active'), false);
        assert.equal(attributes['aria-pressed'], 'false');
        assert.equal(octaveButton.title, 'Pilih tingkat oktaf');
        assert.deepEqual(notices, []);
    });

    test(`${editor}: mode oktaf diterapkan ke setiap nada dalam subdivisi`, () => {
        const { run, classes, attributes, octaveButton, notices } = loadEditor(editor);
        const result = JSON.parse(run(`
            setSubdivision(3);
            cycleOctave();
            inputNote('1');
            inputNote('2');
            const beat = state.bars[0].tracksData[2][0];
            JSON.stringify({
                notes: beat.notes,
                octaves: beat.notes.map((_, idx) => getNoteOctave(beat, idx))
            });
        `));

        assert.deepEqual(result, { notes: ['1', '2', '0'], octaves: ['.', '.', ''] });
        assert.equal(classes.has('active'), true);
        assert.equal(attributes['aria-pressed'], 'true');
        assert.equal(octaveButton.title, 'Pilih tingkat oktaf');
        assert.deepEqual(notices, []);
    });
}
