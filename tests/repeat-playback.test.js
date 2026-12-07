const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { parseMidi } = require('midi-file');

function loadEditor(editor) {
    const html = fs.readFileSync(path.resolve(__dirname, '..', editor), 'utf8');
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
        renderAll = () => {};
        renderScore = () => {};
        hideAllPopups = () => {};
        showAppNotice = (message, isError) => { lastNotice = { message, isError }; };
        let lastNotice = null;
        synths.angklung = {};
    `, context);
    return code => vm.runInContext(code, context);
}

for (const editor of ['notasiangka.html', path.join('app', 'src', 'main', 'assets', 'notasiangka.html')]) {
const testEditor = (name, fn) => test(`${editor}: ${name}`, fn);

testEditor('tanda ulang dibuat di Angklung 1 dan dapat dipasang pada birama yang sama', () => {
    const run = loadEditor(editor);
    const result = JSON.parse(run(`
        activeTrackId = 3;
        applyBarProp('repeatStart');
        const rejected = lastNotice && lastNotice.isError && !state.bars[0].repeatStart;
        activeTrackId = 2;
        applyBarProp('repeatStart');
        applyBarProp('repeatEnd');
        const both = { start: state.bars[0].repeatStart, end: state.bars[0].repeatEnd,
            order: getPlaybackBarOrder() };
        const saved = JSON.stringify(state);
        undo();
        const undoRemovedEnd = !state.bars[0].repeatEnd;
        redo();
        const redoRestoredEnd = state.bars[0].repeatEnd;
        state = JSON.parse(saved);
        const restoredOrder = getPlaybackBarOrder();
        applyBarProp('repeatEnd');
        JSON.stringify({ rejected, both, undoRemovedEnd, redoRestoredEnd, restoredOrder,
            startRemains: state.bars[0].repeatStart,
            endRemoved: !state.bars[0].repeatEnd });
    `));
    assert.deepEqual(result, {
        rejected: true,
        both: { start: true, end: true, order: [0, 0] },
        undoRemovedEnd: true,
        redoRestoredEnd: true,
        restoredOrder: [0, 0],
        startRemains: true,
        endRemoved: true
    });
});

testEditor('pengulangan menyelaraskan semua track, metronom, dinamika dan MIDI', () => {
    const run = loadEditor(editor);
    const result = JSON.parse(run(`
        state.bpm = 120;
        while (state.bars.length < 4) appendEmptyBarForDragCopy();
        state.bars[1].birama = '3/4';
        state.bars[2].birama = '4/4';
        state.bars.forEach((bar, index) => {
            bar.tracksData[2][0].notes = [String(index + 1)];
            bar.tracksData[3][0].notes = ['5'];
        });
        state.bars[0].tracksData[2][0].dyn = 'p';
        state.bars[2].tracksData[2][0].dyn = 'ff';
        selectedBarIdx = 1;
        applyBarProp('repeatStart');
        selectedBarIdx = 2;
        applyBarProp('repeatEnd');
        const tracks = state.tracks.filter(track => track.id === 2 || track.id === 3);
        const score = buildPlaybackEvents(0.5, tracks);
        const selectedOnly = createMidiFile([tracks[1]]);
        JSON.stringify({
            order: score.barOrder,
            metronomeBars: score.metronome.filter(click => click.beatIdx === 0)
                .map(click => [click.barIdx, click.time]),
            starts: tracks.map(track => score.events.filter(event => event.track === track).map(event => event.time)),
            velocities: score.events.filter(event => event.track === tracks[0]).map(event => event.velocity),
            totalTime: score.totalTime,
            startAfterRepeat: getPlaybackStartTime(score.metronome, 3),
            midi: Array.from(selectedOnly)
        });
    `));
    const starts = [0, 2, 3.5, 5.5, 7, 9];
    assert.deepEqual(result.order, [0, 1, 2, 1, 2, 3]);
    assert.deepEqual(result.metronomeBars, result.order.map((bar, index) => [bar, starts[index]]));
    assert.deepEqual(result.starts, [starts, starts]);
    assert.deepEqual(result.velocities, [0.4, 0.4, 1.12, 1.12, 1.12, 1.12]);
    assert.equal(result.totalTime, 11);
    assert.equal(result.startAfterRepeat, 9);

    const midi = parseMidi(Uint8Array.from(result.midi));
    let tick = 0;
    const meters = [];
    for (const event of midi.tracks[0]) {
        tick += event.deltaTime;
        if (event.type === 'timeSignature') meters.push([tick, event.numerator, event.denominator]);
    }
    assert.deepEqual(meters, [[0, 4, 4], [3840, 3, 4], [6720, 4, 4], [10560, 3, 4], [13440, 4, 4]]);
    tick = 0;
    const noteStarts = [];
    for (const event of midi.tracks[1]) {
        tick += event.deltaTime;
        if (event.type === 'noteOn') noteStarts.push(tick);
    }
    assert.deepEqual(noteStarts, [0, 3840, 6720, 10560, 13440, 17280]);
});

testEditor('pengulangan lama dan beberapa bagian terpisah tetap dikenali', () => {
    const run = loadEditor(editor);
    const result = JSON.parse(run(`
        while (state.bars.length < 5) appendEmptyBarForDragCopy();
        state.bars[0].style = 'repeatStart';
        state.bars[2].style = 'repeatEnd';
        state.bars[3].repeatStart = true;
        state.bars[4].repeatEnd = true;
        const order = getPlaybackBarOrder();
        selectedBarIdx = 1;
        applyBarProp('repeatEnd');
        JSON.stringify({ order, legacyEndRemoved: state.bars[2].style === 'normal' });
    `));
    assert.deepEqual(result, { order: [0, 1, 0, 1, 2, 3, 4, 3, 4], legacyEndRemoved: true });
});

testEditor('pemutaran dari birama setelah pengulangan tidak kembali ke bagian sebelumnya', async () => {
    const run = loadEditor(editor);
    const result = JSON.parse(await run(`(async () => {
        appendEmptyBarForDragCopy();
        state.bars[0].repeatStart = true;
        state.bars[0].repeatEnd = true;
        state.bars[0].tracksData[2][0].notes = ['1'];
        state.bars[1].tracksData[2][0].notes = ['2'];
        playbackStartBarIdx = 1;
        clearPlaybackMarker = () => {};
        const scheduled = [];
        let endTime;
        Tone.start = async () => {};
        Tone.loaded = async () => {};
        Tone.Time = () => ({ toSeconds: () => 0.5 });
        Tone.Transport = {
            state: 'stopped', bpm: {},
            stop() {}, cancel() {}, start() {},
            schedule(callback, time) { scheduled.push(time); },
            scheduleOnce(callback, time) { endTime = time; }
        };
        await togglePlay();
        return JSON.stringify({ scheduled, endTime });
    })()`));
    assert.deepEqual(result, { scheduled: [0, 0.5, 1, 1.5, 0], endTime: 2 });
});

testEditor('pengulangan yang tidak berpasangan atau bertingkat dilaporkan', () => {
    const run = loadEditor(editor);
    run('while (state.bars.length < 3) appendEmptyBarForDragCopy()');
    run('state.bars[0].repeatEnd = true');
    assert.throws(() => run('getPlaybackBarOrder()'), /tidak memiliki tanda awal/);
    run('delete state.bars[0].repeatEnd; state.bars[0].repeatStart = true');
    assert.throws(() => run('getPlaybackBarOrder()'), /tidak memiliki tanda akhir/);
    run('state.bars[1].repeatStart = true; state.bars[2].repeatEnd = true');
    assert.throws(() => run('getPlaybackBarOrder()'), /bertingkat belum didukung/);
    run(`state = createNewProjectState(); state.bars[0].style = 'repeatEnd'`);
    assert.throws(() => run('getPlaybackBarOrder()'), /sebelum birama pertama/);
    assert.equal(run(`selectedBarIdx = 0; activeTrackId = 2; applyBarProp('repeatEnd'); state.bars[0].style`), 'normal');
});

testEditor('volta 1 dan volta 2 mengatur urutan pemutaran dengan melewati volta 1 pada pengulangan', () => {
    const run = loadEditor(editor);
    const result = JSON.parse(run(`
        while (state.bars.length < 5) appendEmptyBarForDragCopy();
        // Bar 0: biasa
        // Bar 1: repeatStart (||:)
        // Bar 2: biasa
        // Bar 3: volta 1 + repeatEnd (:||)
        // Bar 4: volta 2
        activeTrackId = 2;
        selectedBarIdx = 1;
        applyBarProp('repeatStart');
        selectedBarIdx = 3;
        applyBarProp('repeatEnd');
        applyBarProp('volta1');
        selectedBarIdx = 4;
        applyBarProp('volta2');

        const stateVolta = {
            v1: state.bars[3].volta,
            v2: state.bars[4].volta,
            rStart: state.bars[1].repeatStart,
            rEnd: state.bars[3].repeatEnd
        };

        const order = getPlaybackBarOrder();

        // Toggle volta off test
        selectedBarIdx = 4;
        applyBarProp('volta2');
        const v2ToggledOff = state.bars[4].volta === undefined;

        JSON.stringify({ stateVolta, order, v2ToggledOff });
    `));
    assert.deepEqual(result.stateVolta, { v1: 1, v2: 2, rStart: true, rEnd: true });
    // Urutan: 0, 1, 2, 3 (Volta 1), repeat ke 1, 2, lewati 3, lanjut ke 4 (Volta 2)
    assert.deepEqual(result.order, [0, 1, 2, 3, 1, 2, 4]);
    assert.equal(result.v2ToggledOff, true);
});

testEditor('tanda navigasi DS. al FINE, DS. al CODA, dan D.C. mengatur alur pemutaran', () => {
    const run = loadEditor(editor);
    const result = JSON.parse(run(`
        // Test DS. al FINE: Bar 0, Bar 1 (SEGNO), Bar 2, Bar 3 (FINE), Bar 4 (DS. al FINE)
        while (state.bars.length < 5) appendEmptyBarForDragCopy();
        selectedBarIdx = 1;
        applyNavMark('SEGNO');
        selectedBarIdx = 3;
        applyNavMark('FINE');
        selectedBarIdx = 4;
        applyNavMark('DS. al FINE');
        const dsFineOrder = getPlaybackBarOrder();

        // Test D.C. (Da Capo al Fine): Bar 0, Bar 1 (FINE), Bar 2, Bar 3 (D.C.)
        state.bars.forEach(b => { b.nav = ''; });
        selectedBarIdx = 1;
        applyNavMark('FINE');
        selectedBarIdx = 3;
        applyNavMark('D.C.');
        const dcOrder = getPlaybackBarOrder();

        // Test DS. al CODA: Bar 0, Bar 1 (SEGNO), Bar 2 (CODA 1), Bar 3 (DS. al CODA), Bar 4 (CODA 2)
        state.bars.forEach(b => { b.nav = ''; });
        selectedBarIdx = 1;
        applyNavMark('SEGNO');
        selectedBarIdx = 2;
        applyNavMark('CODA');
        selectedBarIdx = 3;
        applyNavMark('DS. al CODA');
        selectedBarIdx = 4;
        applyNavMark('CODA');
        const dsCodaOrder = getPlaybackBarOrder();

        JSON.stringify({ dsFineOrder, dcOrder, dsCodaOrder });
    `));
    // DS. al FINE: 0, 1, 2, 3, 4 -> lompat ke Segno (1) -> main sampai Fine (3): [0, 1, 2, 3, 4, 1, 2, 3]
    assert.deepEqual(result.dsFineOrder, [0, 1, 2, 3, 4, 1, 2, 3]);
    // D.C. al FINE: 0, 1, 2, 3 -> lompat ke awal (0) -> main sampai Fine (1): [0, 1, 2, 3, 0, 1]
    assert.deepEqual(result.dcOrder, [0, 1, 2, 3, 0, 1]);
    // DS. al CODA: 0, 1, 2, 3 -> lompat ke Segno (1) -> main sampai Coda 1 (2) -> lompat ke Coda 2 (4): [0, 1, 2, 3, 1, 2, 4]
    assert.deepEqual(result.dsCodaOrder, [0, 1, 2, 3, 1, 2, 4]);

    // Test tanda navigasi tidak berpasangan dilaporkan
    run(`state.bars.forEach(b => { b.nav = ''; }); state.bars[2].nav = 'DS. al FINE';`);
    assert.throws(() => run('getPlaybackBarOrder()'), /Tanda DS. al FINE membutuhkan tanda SEGNO/);
    run(`state.bars[0].nav = 'SEGNO';`);
    assert.throws(() => run('getPlaybackBarOrder()'), /Tanda DS. al FINE membutuhkan tanda FINE/);
});
}
