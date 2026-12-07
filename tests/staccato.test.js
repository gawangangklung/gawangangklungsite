const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { parseMidi } = require('midi-file');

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
    const context = vm.createContext({
        Tone: { Frequency: midi => ({
            toNote: () => `midi-${midi}`,
            toMidi: () => typeof midi === 'number' ? midi : Number(midi.slice(5))
        }) },
        TextEncoder,
        Element: class {},
        document: { getElementById: () => ({ classList: { contains: () => false } }) }
    });
    vm.runInContext(html.slice(start, end), context);
    vm.runInContext(`
        state = createNewProjectState();
        activeTrackId = 2;
        selectedBarIdx = 0;
        selectedBeatIdx = 0;
        currentSubdivision = 1;
        subCursor = 0;
        lastEnteredNote = null;
        renderAll = () => {};
        renderScore = () => {};
        hideAllPopups = () => {};
        previewSingleNote = () => {};
        synths.angklung = {};
    `, context);
    return code => vm.runInContext(code, context);
}

for (const editor of editors) {
    const staccatoDuration = 0.1;
    test(`${editor}: staccato hanya pada nada yang dipilih`, () => {
        for (const subdivision of [2, 3, 4]) {
            const run = loadEditor(editor);
            const result = run(`
                setSubdivision(${subdivision});
                inputNote('1');
                toggleStaccato();
                inputNote('2');
                const beat = state.bars[0].tracksData[2][0];
                const events = buildPlaybackEvents(1, [state.tracks.find(track => track.id === 2)]).events;
                JSON.stringify({ staccatos: beat.staccatos, events: events.map(({ duration, sampler }) => ({ duration, sampler })) });
            `);
            const { staccatos, events } = JSON.parse(result);
            assert.deepEqual(staccatos, [true, ...Array(subdivision - 1).fill(false)]);
            assert.equal(events[0].duration, staccatoDuration);
            assert.equal(events[0].sampler, 'angklung');
            assert.equal(events[1].sampler, 'angklung');
            assert.ok(events[1].duration > events[0].duration);
        }
    });

    test(`${editor}: proyek lama, salin-tempel, dan artikulasi`, () => {
        const run = loadEditor(editor);
        const result = run(`
            const beat = getCurrentBeat();
            Object.assign(beat, { notes: ['1', '2'], stac: true });
            delete beat.staccatos;
            subCursor = 1;
            toggleStaccato();
            const edited = beat.staccatos.slice();
            clipboardBeat = { notes: ['1', '2'], stac: true };
            pasteSelectedBeat();
            const pasted = getNoteStaccato(beat, 1);
            applyArticulation('legato');
            JSON.stringify({ edited, pasted, afterArticulation: getNoteStaccato(beat, 0) });
        `);
        assert.deepEqual(JSON.parse(result), { edited: [true, false], pasted: true, afterArticulation: false });
    });

    test(`${editor}: durasi MIDI staccato Angklung mengabaikan perpanjangan`, () => {
        const run = loadEditor(editor);
        const duration = run(`
            const beat = getCurrentBeat();
            beat.notes = ['1'];
            beat.staccatos = [true];
            state.bars[0].tracksData[2][1].notes = ['.'];
            buildPlaybackEvents(1, [state.tracks.find(track => track.id === 2)]).events[0].duration;
        `);
        assert.equal(duration, staccatoDuration);
    });

    test(`${editor}: durasi MIDI staccato mengikuti slot pendek dan instrumen lain tidak berubah`, () => {
        const run = loadEditor(editor);
        const result = run(`
            const angklung = state.tracks.find(track => track.id === 2);
            const bass = state.tracks.find(track => track.id === 4);
            synths.bassSample = {};
            const angklungBeat = state.bars[0].tracksData[2][0];
            angklungBeat.notes = ['1', '2', '3', '4'];
            angklungBeat.staccatos = [true, false, false, false];
            const bassBeat = state.bars[0].tracksData[4][0];
            bassBeat.notes = ['1'];
            bassBeat.staccatos = [true];
            const events = buildPlaybackEvents(0.08, [angklung, bass]).events;
            JSON.stringify(events.map(({ sampler, duration }) => ({ sampler, duration })));
        `);
        const events = JSON.parse(result);
        assert.equal(events[0].sampler, 'angklung');
        assert.ok(Math.abs(events[0].duration - 0.0196) < 1e-8);
        const bass = events.find(event => event.sampler === 'bassSample');
        assert.ok(Math.abs(bass.duration - 0.032) < 1e-8);
    });

    test(`${editor}: ekspor MIDI mempertahankan durasi staccato Angklung`, () => {
        const run = loadEditor(editor);
        const bytes = JSON.parse(run(`
            state.bpm = 120;
            const beat = state.bars[0].tracksData[2][0];
            beat.notes = ['1'];
            beat.staccatos = [true];
            JSON.stringify(Array.from(createMidiFile([state.tracks.find(track => track.id === 2)])));
        `));
        const midi = parseMidi(Uint8Array.from(bytes));
        const notes = midi.tracks[1].filter(event => event.type === 'noteOn' || event.type === 'noteOff');
        assert.deepEqual(notes.map(event => event.type), ['noteOn', 'noteOff']);
        assert.equal(notes[0].noteNumber, 60);
        const duration = notes[1].deltaTime / midi.header.ticksPerBeat * 0.5;
        assert.ok(Math.abs(duration - staccatoDuration) < 0.001);
    });

    test(`${editor}: Shift+6 menandai nada yang baru ditulis`, () => {
        const run = loadEditor(editor);
        const result = run(`
            setSubdivision(2);
            inputNote('1');
            const event = { key: 'Shift', code: 'ShiftLeft', shiftKey: true, preventDefault() {} };
            handleEditorKeydown(event);
            event.key = '6';
            event.code = 'Digit6';
            handleEditorKeydown(event);
            JSON.stringify(state.bars[0].tracksData[2][0].staccatos);
        `);
        assert.deepEqual(JSON.parse(result), [true, false]);
    });

    test(`${editor}: drag seleksi menerapkan titik atas, titik bawah, dan staccato ke seluruh notasi`, () => {
        const run = loadEditor(editor);
        const result = JSON.parse(run(`
            // Isi 3 ketukan dengan nada: beat 0 = ['1','2'], beat 1 = ['3'], beat 2 = ['4']
            setSubdivision(2);
            state.bars[0].tracksData[2][0].notes = ['1', '2'];
            state.bars[0].tracksData[2][1].notes = ['3'];
            state.bars[0].tracksData[2][2].notes = ['4'];

            // Simulasikan seleksi drag dari ketukan 0 sampai ketukan 2
            dragCopySelection = { trackId: 2, startAbs: 0, endAbs: 2 };

            // 1. Terapkan titik atas (.)
            setOctave('.');
            const octUpper = [
                state.bars[0].tracksData[2][0].octs.slice(0, 2),
                getNoteOctave(state.bars[0].tracksData[2][1], 0),
                getNoteOctave(state.bars[0].tracksData[2][2], 0)
            ];

            // 2. Terapkan titik bawah (,)
            setOctave(',');
            const octLower = [
                state.bars[0].tracksData[2][0].octs.slice(0, 2),
                getNoteOctave(state.bars[0].tracksData[2][1], 0),
                getNoteOctave(state.bars[0].tracksData[2][2], 0)
            ];

            // 3. Terapkan staccato (^)
            toggleStaccato();
            const staccatosApplied = [
                state.bars[0].tracksData[2][0].staccatos.slice(0, 2),
                getNoteStaccato(state.bars[0].tracksData[2][1], 0),
                getNoteStaccato(state.bars[0].tracksData[2][2], 0)
            ];

            // 4. Toggle staccato off
            toggleStaccato();
            const staccatosRemoved = [
                state.bars[0].tracksData[2][0].staccatos.slice(0, 2),
                getNoteStaccato(state.bars[0].tracksData[2][1], 0),
                getNoteStaccato(state.bars[0].tracksData[2][2], 0)
            ];

            JSON.stringify({ octUpper, octLower, staccatosApplied, staccatosRemoved });
        `));
        assert.deepEqual(result.octUpper, [['.', '.'], '.', '.']);
        assert.deepEqual(result.octLower, [[',', ','], ',', ',']);
        assert.deepEqual(result.staccatosApplied, [[true, true], true, true]);
        assert.deepEqual(result.staccatosRemoved, [[false, false], false, false]);
    });
}

for (const editor of editors) {
test(`${editor}: pemutaran memicu sampel utuh dan menghentikannya saat Stop`, async () => {
    const run = loadEditor(editor);
    const result = JSON.parse(await run(`(async () => {
        const beat = state.bars[0].tracksData[2][0];
        beat.notes = ['1'];
        beat.staccatos = [true];
        const scheduled = [];
        const calls = [];
        synths.angklung = {
            triggerAttackRelease(...args) { calls.push(['play', ...args]); },
            releaseAll() { calls.push(['stop']); }
        };
        clearPlaybackMarker = () => {};
        Tone.start = async () => {};
        Tone.loaded = async () => {};
        Tone.Time = () => ({ toSeconds: () => 0.5 });
        Tone.Transport = {
            state: 'stopped', bpm: {},
            stop() { this.state = 'stopped'; }, cancel() {},
            start() { this.state = 'started'; },
            schedule(callback, time) { scheduled.push({ callback, time }); },
            scheduleOnce() {}
        };
        await togglePlay();
        scheduled[4].callback(5);
        await togglePlay();
        return JSON.stringify(calls);
    })()`));
    assert.deepEqual(result[0].slice(0, 4), ['play', 'midi-60', 0.1, 5]);
    assert.ok(result[0][4] > 0);
    assert.deepEqual(result[1], ['stop']);
    assert.equal(result.length, 2);
});

test(`${editor}: pemutaran Angklung biasa menghasilkan satu suara tanpa mengubah bass`, async () => {
    const run = loadEditor(editor);
    const result = JSON.parse(await run(`(async () => {
        state.bars[0].tracksData[2][0].notes = ['1'];
        state.bars[0].tracksData[4][0].notes = ['1'];
        const scheduled = [];
        const calls = [];
        synths.angklung = { triggerAttackRelease(...args) { calls.push(['angklung', ...args]); } };
        synths.bassSample = { triggerAttackRelease(...args) { calls.push(['bass', ...args]); } };
        clearPlaybackMarker = () => {};
        Tone.start = async () => {};
        Tone.loaded = async () => {};
        Tone.Time = () => ({ toSeconds: () => 0.5 });
        Tone.Transport = {
            state: 'stopped', bpm: {}, stop() {}, cancel() {}, start() {},
            schedule(callback) { scheduled.push(callback); },
            scheduleOnce() {}
        };
        await togglePlay();
        scheduled.slice(4).forEach(callback => callback(5));
        return JSON.stringify(calls);
    })()`));
    const angklung = result.filter(call => call[0] === 'angklung');
    const bass = result.filter(call => call[0] === 'bass');
    assert.equal(angklung.length, 1);
    assert.equal(bass.length, 1);
    assert.equal(angklung[0][1], 'midi-60');
    assert.equal(angklung[0][3], 5);
    assert.ok(angklung[0][4] > 0);
});
}
