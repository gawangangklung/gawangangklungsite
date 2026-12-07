const test = require('node:test');
const assert = require('node:assert/strict');
const { writeMidi } = require('midi-file');
const { buildState } = require('../midi-import');

function track(notes, end = 1920) {
    const events = notes.flatMap(({ pitch, start, duration }) => [
        { tick: start, type: 'noteOn', channel: 0, noteNumber: pitch, velocity: 100 },
        { tick: start + duration, type: 'noteOff', channel: 0, noteNumber: pitch, velocity: 0 }
    ]).sort((a, b) => a.tick - b.tick || (a.type === 'noteOff' ? -1 : 1));
    events.push({ tick: end, type: 'endOfTrack' });
    let previous = 0;
    return events.map(({ tick, ...event }) => {
        const deltaTime = tick - previous;
        previous = tick;
        return { deltaTime, ...event };
    });
}

function midi(tracks) {
    return Uint8Array.from(writeMidi({ header: { format: tracks.length === 1 ? 0 : 1, ticksPerBeat: 480 }, tracks }));
}

test('hitung track tempo dalam pemetaan, serta pertahankan nada dan pecahan', () => {
    const conductor = [
        { deltaTime: 0, type: 'setTempo', microsecondsPerBeat: 500000 },
        { deltaTime: 0, type: 'timeSignature', numerator: 4, denominator: 4, metronome: 24, thirtyseconds: 8 },
        { deltaTime: 1920, type: 'endOfTrack' }
    ];
    const result = buildState(midi([
        conductor,
        track([{ pitch: 61, start: 0, duration: 240 }, { pitch: 62, start: 240, duration: 240 }]),
        track([{ pitch: 24, start: 0, duration: 480 }])
    ]), 'contoh.mid');
    assert.deepEqual(result.state.tracks.map(item => item.instrument), ['piano', 'angklung', 'bass']);
    assert.deepEqual(result.state.bars[0].tracksData[1][0].notes, ['1', '2']);
    assert.deepEqual(result.state.bars[0].tracksData[1][0].accs, ['/', '']);
    assert.equal(result.state.bars[0].tracksData[2][0].notes[0], '1');
    assert.equal(result.state.bpm, 120);
});

test('MIDI satu track menjadi Angklung dan nada panjang diperpanjang', () => {
    const result = buildState(midi([track([{ pitch: 60, start: 0, duration: 960 }])]), 'tunggal.mid');
    assert.deepEqual(result.state.tracks.map(item => item.instrument), ['piano', 'angklung', 'bass']);
    assert.equal(result.state.bars[0].tracksData[1][0].notes[0], '1');
    assert.equal(result.state.bars[0].tracksData[1][1].notes[0], '.');
});

test('triol dikenali dan nada bersamaan yang tak didukung diperingatkan', () => {
    const result = buildState(midi([track([
        { pitch: 60, start: 0, duration: 160 },
        { pitch: 64, start: 0, duration: 160 },
        { pitch: 62, start: 160, duration: 160 },
        { pitch: 64, start: 320, duration: 160 }
    ])]), 'triol.mid');
    assert.deepEqual(result.state.bars[0].tracksData[1][0].notes, ['3', '2', '3']);
    assert.ok(result.warnings.some(warning => warning.includes('bersamaan')));
});

test('akor Gambang diidentifikasi dan tempo berubah diperingatkan', () => {
    const chord = track([
        { pitch: 67, start: 0, duration: 480 },
        { pitch: 72, start: 0, duration: 480 },
        { pitch: 76, start: 0, duration: 480 }
    ]);
    chord.unshift({ deltaTime: 0, type: 'setTempo', microsecondsPerBeat: 500000 });
    chord.splice(chord.length - 1, 0, { deltaTime: 0, type: 'setTempo', microsecondsPerBeat: 600000 });
    const result = buildState(midi([chord, track([])]), 'akor.mid');
    assert.equal(result.state.bars[0].tracksData[0][0].notes[0], 'gambang:C:major');
    assert.ok(result.warnings.some(warning => warning.includes('tempo')));
});

test('berkas tidak lengkap dan format tidak didukung ditolak', () => {
    const bytes = midi([track([{ pitch: 60, start: 0, duration: 480 }])]);
    assert.throws(() => buildState(bytes.slice(0, -1), 'rusak.mid'), /tidak lengkap/);
    const smpte = Uint8Array.from(bytes);
    smpte[12] = 0xe7;
    assert.throws(() => buildState(smpte, 'smpte.mid'), /SMPTE/);
    const badEnd = Uint8Array.from(bytes);
    badEnd[badEnd.length - 1] = 1;
    assert.throws(() => buildState(badEnd, 'rusak.mid'), /penutup/);
});

test('pengontrol dan perkusi dilaporkan sebagai penyesuaian', () => {
    const events = [
        { deltaTime: 0, type: 'controller', channel: 9, controllerType: 64, value: 127 },
        { deltaTime: 0, type: 'noteOn', channel: 9, noteNumber: 40, velocity: 100 },
        { deltaTime: 480, type: 'noteOff', channel: 9, noteNumber: 40, velocity: 0 },
        { deltaTime: 1440, type: 'endOfTrack' }
    ];
    const result = buildState(midi([events]), 'perkusi.mid');
    assert.ok(result.warnings.some(warning => warning.includes('Pengontrol')));
    assert.ok(result.warnings.some(warning => warning.includes('perkusi')));
});
