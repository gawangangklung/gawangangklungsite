(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory(require('midi-file').parseMidi);
    } else {
        root.HizarqiMidiImport = factory(root.parseMidiFile);
    }
}(typeof globalThis === 'object' ? globalThis : this, function (parseMidi) {
    'use strict';

    const pitches = ['1', '1/', '2', '2/', '3', '4', '4/', '5', '5/', '6', '6/', '7'];
    const roots = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
    const qualities = { major: [0, 4, 7], minor: [0, 3, 7], maj7: [0, 4, 7, 11], 7: [0, 4, 7, 10] };

    function validateChunks(bytes) {
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const text = offset => String.fromCharCode(...bytes.slice(offset, offset + 4));
        if (bytes.length < 14 || text(0) !== 'MThd' || view.getUint32(4) !== 6) {
            throw new Error('Header MIDI tidak valid.');
        }
        const format = view.getUint16(8);
        const count = view.getUint16(10);
        const division = view.getUint16(12);
        if (format > 1 || (format === 0 && count !== 1)) throw new Error('Format MIDI ini tidak didukung.');
        if (!count || count > 64) throw new Error('MIDI harus memiliki 1–64 track.');
        if (!division || division & 0x8000) throw new Error('MIDI berbasis SMPTE tidak didukung.');
        let offset = 14;
        for (let i = 0; i < count; i++) {
            if (offset + 8 > bytes.length || text(offset) !== 'MTrk') throw new Error(`Track MIDI ${i + 1} tidak lengkap.`);
            const length = view.getUint32(offset + 4);
            offset += 8;
            if (length === 0 || length > bytes.length - offset) throw new Error(`Track MIDI ${i + 1} tidak lengkap.`);
            if (length < 4 || bytes[offset + length - 3] !== 0xff ||
                bytes[offset + length - 2] !== 0x2f || bytes[offset + length - 1] !== 0) {
                throw new Error(`Track MIDI ${i + 1} tidak memiliki penutup yang valid.`);
            }
            offset += length;
        }
        if (offset !== bytes.length) throw new Error('Ada data yang tidak dikenali setelah track MIDI.');
    }

    function readTracks(midi, warnings) {
        const metadata = [];
        let lastTick = 0;
        let noteCount = 0;
        const tracks = midi.tracks.map((events, trackIndex) => {
            let tick = 0;
            const active = new Map();
            const notes = [];
            let ended = false;
            for (const event of events) {
                if (!Number.isSafeInteger(event.deltaTime) || event.deltaTime < 0 || ended) {
                    throw new Error(`Data track ${trackIndex + 1} tidak valid.`);
                }
                tick += event.deltaTime;
                if (!Number.isSafeInteger(tick)) throw new Error('Waktu MIDI terlalu panjang.');
                if (event.type === 'endOfTrack') ended = true;
                if (event.type === 'setTempo' || event.type === 'timeSignature') metadata.push({ ...event, tick });
                if (event.type === 'pitchBend' || event.type === 'controller' ||
                    event.type === 'channelAftertouch' || event.type === 'noteAftertouch') {
                    warnings.add('Pengontrol MIDI (termasuk sustain, volume dan pitch bend) tidak diimpor.');
                }
                if (event.type !== 'noteOn' && event.type !== 'noteOff') continue;
                if (!Number.isInteger(event.noteNumber) || event.noteNumber < 0 || event.noteNumber > 127 ||
                    !Number.isInteger(event.channel) || !Number.isInteger(event.velocity)) {
                    throw new Error(`Nada pada track ${trackIndex + 1} tidak valid.`);
                }
                const key = `${event.channel}:${event.noteNumber}`;
                if (event.type === 'noteOn') {
                    if (event.channel === 9) warnings.add('Track perkusi diubah menjadi instrumen sesuai urutan track.');
                    if (++noteCount > 50000) throw new Error('MIDI terlalu banyak nada (maksimal 50.000).');
                    if (!active.has(key)) active.set(key, []);
                    active.get(key).push({ pitch: event.noteNumber, start: tick, velocity: event.velocity });
                } else {
                    const queue = active.get(key);
                    if (!queue || !queue.length) throw new Error(`Note-off tanpa note-on pada track ${trackIndex + 1}.`);
                    const note = queue.shift();
                    if (tick <= note.start) throw new Error(`Durasi nada pada track ${trackIndex + 1} tidak valid.`);
                    note.end = tick;
                    notes.push(note);
                }
            }
            if (!ended || [...active.values()].some(queue => queue.length)) {
                throw new Error(`Track ${trackIndex + 1} tidak lengkap atau memiliki nada yang belum berakhir.`);
            }
            lastTick = Math.max(lastTick, tick);
            return notes;
        });
        return { tracks, metadata: metadata.sort((a, b) => a.tick - b.tick), lastTick };
    }

    function chooseChord(notes, warnings) {
        const classes = new Set(notes.map(note => note.pitch % 12));
        let best;
        for (let root = 0; root < 12; root++) {
            for (const [quality, intervals] of Object.entries(qualities)) {
                const chord = new Set(intervals.map(interval => (root + interval) % 12));
                const missing = [...chord].filter(pitch => !classes.has(pitch)).length;
                const extra = [...classes].filter(pitch => !chord.has(pitch)).length;
                const score = missing + extra;
                if (!best || score < best.score ||
                    (score === best.score && root === Math.min(...notes.map(note => note.pitch)) % 12)) {
                    best = { root, quality, score };
                }
            }
        }
        const intervals = qualities[best.quality];
        const expected = [...intervals.slice(2), ...intervals.slice(0, 2).map(value => value + 12)]
            .map(value => 60 + best.root + value).sort((a, b) => a - b);
        const actual = notes.map(note => note.pitch).sort((a, b) => a - b);
        if (best.score || actual.length !== expected.length || actual.some((pitch, index) => pitch !== expected[index])) {
            warnings.add('Nada atau posisi oktaf akor Gambang disesuaikan ke akor yang tersedia.');
        }
        return `gambang:${roots[best.root]}:${best.quality}`;
    }

    function numericNote(pitch, isBass, warnings) {
        const base = isBass ? 24 : 60;
        const min = base - 24;
        const max = base + 35;
        if (pitch < min || pitch > max) {
            warnings.add('Nada di luar rentang oktaf aplikasi digeser ke oktaf terdekat.');
            while (pitch < min) pitch += 12;
            while (pitch > max) pitch -= 12;
        }
        const offset = pitch - base;
        const octave = Math.floor(offset / 12);
        const value = pitches[((offset % 12) + 12) % 12];
        return { note: value[0], acc: value.length > 1 ? '/' : '', oct: ['', '.', '..'][octave] || (octave === -1 ? ',' : octave === -2 ? ',,' : '') };
    }

    function nearestIndex(boundaries, value) {
        let low = 0;
        let high = boundaries.length - 1;
        while (low < high) {
            const mid = Math.floor((low + high) / 2);
            if (boundaries[mid] < value) low = mid + 1;
            else high = mid;
        }
        return low > 0 && value - boundaries[low - 1] <= boundaries[low] - value ? low - 1 : low;
    }

    function buildState(bytes, filename) {
        if (!(bytes instanceof Uint8Array) || bytes.length > 2 * 1024 * 1024) throw new Error('Ukuran MIDI maksimal 2 MB.');
        validateChunks(bytes);
        let midi;
        try {
            midi = parseMidi(bytes);
        } catch (error) {
            throw new Error(`MIDI tidak dapat dibaca: ${error.message || String(error)}`);
        }
        if (midi.tracks.length !== midi.header.numTracks) throw new Error('Jumlah track MIDI tidak sesuai header.');
        const warnings = new Set();
        const { tracks: sourceTracks, metadata, lastTick } = readTracks(midi, warnings);
        const ppq = midi.header.ticksPerBeat;
        const tempos = metadata.filter(event => event.type === 'setTempo');
        const meters = metadata.filter(event => event.type === 'timeSignature');
        if (tempos.some(event => !Number.isInteger(event.microsecondsPerBeat) || event.microsecondsPerBeat <= 0)) throw new Error('Tempo MIDI tidak valid.');
        if (meters.some(event => !Number.isInteger(event.numerator) || event.numerator < 1 || !Number.isInteger(event.denominator) || event.denominator < 1)) throw new Error('Birama MIDI tidak valid.');
        const firstTempo = tempos.find(event => event.tick === 0);
        const bpm = firstTempo ? Math.round(60000000000 / firstTempo.microsecondsPerBeat) / 1000 : 120;
        if (tempos.some(event => event.tick > 0 || event.microsecondsPerBeat !== (firstTempo && firstTempo.microsecondsPerBeat))) {
            warnings.add('Perubahan tempo diabaikan; tempo awal digunakan.');
        }
        const firstMeter = meters.find(event => event.tick === 0);
        const numerator = firstMeter ? firstMeter.numerator : 4;
        const denominator = firstMeter ? firstMeter.denominator : 4;
        let beatsPerBar = numerator;
        if (denominator !== 4 || ![2, 3, 4].includes(numerator)) {
            const quarters = numerator * 4 / denominator;
            beatsPerBar = [2, 3, 4].includes(quarters) ? quarters : 4;
            warnings.add(`Birama ${numerator}/${denominator} disesuaikan menjadi ${beatsPerBar}/4.`);
        }
        if (meters.some(event => event.tick > 0 || event.numerator !== numerator || event.denominator !== denominator)) {
            warnings.add('Perubahan birama diabaikan; birama awal digunakan.');
        }
        if (midi.tracks.some(track => track.some(event => event.type === 'keySignature' && (event.key !== 0 || event.scale !== 0)))) {
            warnings.add('Nada dasar ditulis sebagai Do = C; tinggi nada tetap mengikuti MIDI.');
        }
        const barCount = Math.max(1, Math.ceil(lastTick / ppq / beatsPerBar));
        if (barCount > 500) throw new Error('MIDI terlalu panjang (maksimal 500 bar).');
        const totalBeats = barCount * beatsPerBar;
        if (totalBeats * Math.max(sourceTracks.length, 3) > 16000) {
            throw new Error('Gabungan jumlah track dan bar terlalu besar untuk ditampilkan.');
        }
        const targetTracks = sourceTracks.length === 1
            ? [{ id: 0, name: 'Gambang', instrument: 'piano', volume: 0.8 },
                { id: 1, name: 'ANGKLUNG_1', instrument: 'angklung', volume: 0.9 },
                { id: 2, name: 'CONTRA BASS', instrument: 'bass', volume: 0.85 }]
            : sourceTracks.map((_, index) => index === 0
                ? { id: index, name: 'Gambang', instrument: 'piano', volume: 0.8 }
                : index === sourceTracks.length - 1
                    ? { id: index, name: 'CONTRA BASS', instrument: 'bass', volume: 0.85 }
                    : { id: index, name: `ANGKLUNG_${index}`, instrument: 'angklung', volume: 0.9 });
        const bars = Array.from({ length: barCount }, () => ({ style: 'normal', nav: '', tracksData: {} }));
        const emptyBeat = () => ({ notes: ['0'], oct: '', octs: [], acc: '', accs: [], stac: false, dyn: '', art: '' });
        targetTracks.forEach(track => bars.forEach(bar => { bar.tracksData[track.id] = Array.from({ length: beatsPerBar }, emptyBeat); }));

        sourceTracks.forEach((notes, sourceIndex) => {
            const target = targetTracks[sourceTracks.length === 1 ? 1 : sourceIndex];
            if (!notes.length) return;
            warnings.add('Velocity dan dinamika MIDI tidak diimpor.');
            const startsByBeat = Array.from({ length: totalBeats }, () => []);
            notes.forEach(note => {
                for (const tick of [note.start, note.end]) {
                    const beat = Math.min(totalBeats - 1, Math.floor(tick / ppq));
                    startsByBeat[beat].push(tick / ppq - beat);
                }
            });
            const boundaries = [];
            const cells = [];
            for (let beat = 0; beat < totalBeats; beat++) {
                let bestSub = 1;
                let bestError = Infinity;
                for (const sub of [1, 2, 3, 4]) {
                    const error = startsByBeat[beat].reduce((sum, value) => sum + Math.abs(value - Math.round(value * sub) / sub), 0);
                    if (error < bestError - 1e-8) { bestError = error; bestSub = sub; }
                }
                const cell = bars[Math.floor(beat / beatsPerBar)].tracksData[target.id][beat % beatsPerBar];
                cell.notes = Array(bestSub).fill('0');
                cell.octs = Array(bestSub).fill('');
                cell.accs = Array(bestSub).fill('');
                for (let slot = 0; slot < bestSub; slot++) {
                    boundaries.push(beat + slot / bestSub);
                    cells.push({ cell, slot });
                }
            }
            boundaries.push(totalBeats);
            const starts = new Map();
            for (const note of notes) {
                const start = Math.min(cells.length - 1, nearestIndex(boundaries, note.start / ppq));
                const end = Math.max(start + 1, nearestIndex(boundaries, note.end / ppq));
                if (Math.abs(boundaries[start] - note.start / ppq) > 1 / 24 ||
                    Math.abs(boundaries[end] - note.end / ppq) > 1 / 24) {
                    warnings.add('Waktu atau durasi sebagian nada dibulatkan ke pecahan ketukan terdekat.');
                }
                if (!starts.has(start)) starts.set(start, []);
                starts.get(start).push({ ...note, endSlot: end });
            }
            let heldUntil = 0;
            for (let index = 0; index < cells.length; index++) {
                const { cell, slot } = cells[index];
                const onset = starts.get(index);
                if (onset) {
                    if (index < heldUntil) warnings.add('Nada yang bertumpuk disesuaikan karena track tidak mendukung polifoni bebas.');
                    let chosen;
                    if (target.instrument === 'piano') {
                        cell.notes[slot] = chooseChord(onset, warnings);
                        heldUntil = Math.max(...onset.map(note => note.endSlot));
                        if (onset.some(note => note.endSlot !== heldUntil)) warnings.add('Durasi nada dalam akor Gambang disamakan.');
                    } else {
                        if (onset.length > 1) warnings.add('Nada bersamaan pada Angklung atau Contra Bass dipilih nada tertingginya.');
                        chosen = onset.reduce((a, b) => a.pitch >= b.pitch ? a : b);
                        const converted = numericNote(chosen.pitch, target.instrument === 'bass', warnings);
                        cell.notes[slot] = converted.note;
                        cell.accs[slot] = converted.acc;
                        cell.octs[slot] = converted.oct;
                        heldUntil = chosen.endSlot;
                    }
                } else if (index < heldUntil) {
                    cell.notes[slot] = '.';
                }
            }
        });
        return {
            state: {
                title: `"${(filename || 'MIDI').replace(/\.(mid|midi)$/i, '').replace(/"/g, '') || 'MIDI'}"`,
                arranger: '', subtitle: '', key: 'C', bpm, birama: `${beatsPerBar}/4`,
                tracks: targetTracks, bars
            },
            warnings: [...warnings]
        };
    }

    return { buildState };
}));
