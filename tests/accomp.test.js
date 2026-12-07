const path = require('node:path');
const { writeMidi } = require('midi-file');

if (process.versions.electron) {
    const { app, BrowserWindow } = require('electron');

    function midiTrack(pitches) {
        return [
            ...pitches.map(noteNumber => ({ deltaTime: 0, type: 'noteOn', channel: 0, noteNumber, velocity: 100 })),
            ...pitches.map((noteNumber, index) => ({ deltaTime: index ? 0 : 480, type: 'noteOff', channel: 0, noteNumber, velocity: 0 })),
            { deltaTime: 1440, type: 'endOfTrack' }
        ];
    }

    app.whenReady().then(async () => {
        const window = new BrowserWindow({ show: false, webPreferences: { partition: 'accomp-test' } });
        await window.loadFile(process.argv[2], { query: { new: '1' } });
        const evaluate = code => window.webContents.executeJavaScript(code);
        const fresh = await evaluate(`(async () => {
            await Tone.loaded();
            state = createNewProjectState();
            state.bpm = 120;
            const main = state.tracks.find(track => track.role === 'accomp');
            const co = state.tracks.find(track => track.role === 'coAccomp');
            activeTrackId = co.id;
            selectedBarIdx = 0;
            selectedBeatIdx = 0;
            const preview = previewInstrumentNote;
            previewInstrumentNote = () => {};
            inputNote('1');
            previewInstrumentNote = preview;
            const input = state.bars[0].tracksData[co.id][0].notes[0];
            state.bars[0].tracksData[main.id][0].notes = [input];
            const previewCalls = [];
            const originalTrigger = synths.gambang.triggerAttackRelease;
            synths.gambang.triggerAttackRelease = (notes, duration, time, velocity) =>
                previewCalls.push({ notes: notes.map(note => Tone.Frequency(note).toMidi()), velocity });
            await previewInstrumentNote('gambang', '1:major');
            activeTrackId = main.id;
            await previewInstrumentNote('gambang', '1:major');
            await previewInstrumentNote('gambang', '2:major');
            await previewInstrumentNote('gambang', '2:minor');
            activeTrackId = co.id;
            await previewInstrumentNote('gambang', '2:major');
            await previewInstrumentNote('gambang', '2:minor');
            synths.gambang.triggerAttackRelease = originalTrigger;

            const chordPairs = ['1:major', '2:minor', '7:maj7', 'C:7', 'F#:major'].map(token => [
                getInstrumentNote('gambang', token, main).notes.map(note => Tone.Frequency(note).toMidi()),
                getInstrumentNote('gambang', token, co).notes.map(note => Tone.Frequency(note).toMidi())
            ]);
            const notesFor = token => getInstrumentNote('gambang', token, main).notes
                .map(note => Tone.Frequency(note).toMidi());
            const unchanged = ['2:maj7', '2:7', '3:major', 'D:major'].map(notesFor);
            state.key = 'G';
            const degreeTwoInG = ['2:major', '2:minor'].map(notesFor);
            state.key = 'C';
            state.bars[0].tracksData[main.id][1].notes = ['5'];
            state.bars[0].tracksData[co.id][1].notes = ['5'];
            for (const track of [main, co]) {
                state.bars[0].tracksData[track.id][2].notes = ['gambang:2:major'];
                state.bars[0].tracksData[track.id][3].notes = ['gambang:2:minor'];
            }
            const events = buildPlaybackEvents(0.5, [main, co]).events.map(event => ({
                id: event.track.id, note: Tone.Frequency(event.note).toMidi(), sampler: event.sampler
            }));
            const midi = Array.from(createMidiFile([main, co]));
            co.volume = 0.3;
            const volumes = [getTrackVelocity(main), getTrackVelocity(co)];
            co.muted = true;
            const mutedMidi = Array.from(createMidiFile([main, co]));
            co.muted = false;
            co.volume = 0.8;
            for (const beat of state.bars[0].tracksData[co.id].slice(1)) beat.notes = ['0'];
            const wav = new DataView(await (await createAudioFile([co])).arrayBuffer());
            const duration = (wav.byteLength - 44) / (44100 * 4);
            const context = new Tone.OfflineContext(2, duration, 44100);
            const sampler = await new Promise((resolve, reject) => {
                const instrument = new Tone.Sampler({
                    context, urls: { D4: './audio/Gambang_tuned.wav' },
                    onload: () => resolve(instrument), onerror: reject
                }).toDestination();
            });
            [76, 79, 84].forEach((midi, index) => {
                const offset = index * 0.0135;
                context.transport.schedule(time => sampler.triggerAttackRelease(
                    Tone.Frequency(midi, 'midi').toNote(), 0.225 - offset, time, 0.8
                ), offset);
            });
            context.transport.start(0);
            const reference = await context.render();
            let maxDifference = 0;
            let peak = 0;
            for (let frame = 0; frame < reference.length; frame++) {
                for (let channel = 0; channel < 2; channel++) {
                    const value = Math.max(-1, Math.min(1, reference.getChannelData(channel)[frame]));
                    const expected = Math.trunc(value < 0 ? value * 32768 : value * 32767);
                    const actual = wav.getInt16(44 + 4 * frame + 2 * channel, true);
                    peak = Math.max(peak, Math.abs(actual));
                    maxDifference = Math.max(maxDifference, Math.abs(actual - expected));
                }
            }
            sampler.dispose();
            context.dispose();
            return { names: state.tracks.map(track => track.name), ids: [main.id, co.id], input,
                previewCalls, chordPairs, unchanged, degreeTwoInG, events, midi, mutedMidi, volumes, maxDifference, peak };
        })()`);

        const qualityEditing = await evaluate(`(() => {
            const originalPreview = previewInstrumentNote;
            const previews = [];
            previewInstrumentNote = (instrument, note) => {
                const track = state.tracks.find(item => item.id === activeTrackId);
                previews.push(getInstrumentNote(instrument, note, track).notes.map(value => Tone.Frequency(value).toMidi()));
            };
            const quality = document.getElementById('gambangQuality');
            const root = document.getElementById('gambangRoot');
            const chooseQuality = value => {
                quality.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
                quality.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
                quality.value = value;
                quality.dispatchEvent(new Event('change', { bubbles: true }));
            };
            const clickNote = (beat, index) => {
                const cell = document.querySelector('.beat-cell[data-track-id="' + activeTrackId +
                    '"][data-bar-index="0"][data-beat-index="' + beat + '"]');
                const glyph = cell.querySelectorAll('.note-glyph')[index];
                glyph.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
                glyph.click();
            };
            const reset = (trackId, subdivision) => {
                state = createNewProjectState();
                activeTrackId = trackId;
                selectedBarIdx = 0;
                selectedBeatIdx = 0;
                currentSubdivision = subdivision;
                subCursor = 0;
                lastEnteredNote = null;
                historyStack = [];
                redoStack = [];
                quality.value = '';
                root.value = '';
                renderAll();
            };

            reset(0, 1);
            inputNote('2');
            chooseQuality('minor');
            const immediate = [state.bars[0].tracksData[0][0].notes[0], selectedBeatIdx,
                state.bars[0].tracksData[0][1].notes[0], previews.at(-1)];
            chooseQuality('major');
            const switchedBack = state.bars[0].tracksData[0][0].notes[0];
            clickNote(0, 0);
            chooseQuality('minor');
            chooseQuality('7');
            const seventh = state.bars[0].tracksData[0][0].notes[0];
            undo();
            const undone = state.bars[0].tracksData[0][0].notes[0];
            redo();
            const redone = state.bars[0].tracksData[0][0].notes[0];

            reset(1, 3);
            inputNote('1');
            inputNote('2');
            chooseQuality('minor');
            const coPreview = previews.at(-1);
            chooseQuality('maj7');
            clickNote(0, 0);
            chooseQuality('minor');
            const subdivision = state.bars[0].tracksData[1][0].notes.slice();

            reset(0, 1);
            inputNote('1');
            clickNote(1, 0);
            chooseQuality('minor');
            const pending = [state.bars[0].tracksData[0][0].notes[0], quality.value];
            inputNote('3');
            root.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
            root.value = 'D';
            root.dispatchEvent(new Event('change', { bubbles: true }));
            chooseQuality('major');
            const entered = state.bars[0].tracksData[0].slice(0, 3).map(beat => beat.notes[0]);
            previewInstrumentNote = originalPreview;
            return { immediate, switchedBack, seventh, undone, redone, subdivision, coPreview, pending, entered };
        })()`);

        await evaluate(`(() => {
            const legacy = createNewProjectState();
            legacy.tracks = legacy.tracks.filter(track => track.role !== 'coAccomp');
            legacy.tracks[0].name = 'Gambang';
            delete legacy.tracks[0].role;
            delete legacy.bars[0].tracksData[1];
            legacy.bars[0].tracksData[0][0].notes = ['gambang:C:minor'];
            legacy.bars[0].tracksData[20] = [emptyBeat()];
            const second = JSON.parse(JSON.stringify(legacy.bars[0]));
            second.birama = '3/4';
            legacy.bars.push(second);
            localStorage.setItem(PROJECTS_STORAGE_KEY, JSON.stringify([{ id: 'legacy', state: legacy }]));
        })()`);
        await window.loadFile(process.argv[2], { query: { project: 'legacy' } });
        const migration = await evaluate(`(() => {
            const co = state.tracks.find(track => track.role === 'coAccomp');
            ensureAccompanimentTracks(state);
            saveProject();
            return { order: state.tracks.map(track => track.id), id: co.id,
                original: state.bars[0].tracksData[0][0].notes[0],
                sizes: state.bars.map(bar => bar.tracksData[co.id].length),
                coCount: state.tracks.filter(track => track.role === 'coAccomp').length };
        })()`);
        await window.loadFile(process.argv[2], { query: { project: 'legacy' } });
        const reloaded = await evaluate(`({
            order: state.tracks.map(track => track.id),
            original: state.bars[0].tracksData[0][0].notes[0],
            coCount: state.tracks.filter(track => track.role === 'coAccomp').length
        })`);

        const bytes = Array.from(writeMidi({
            header: { format: 1, ticksPerBeat: 480 },
            tracks: [midiTrack([67, 72, 76]), midiTrack([60]), midiTrack([24])]
        }));
        const imported = await evaluate(`(async () => {
            window.confirm = () => true;
            const file = new File([new Uint8Array(${JSON.stringify(bytes)})], 'tes.mid');
            await importMidiFile({ files: [file], value: 'tes.mid' });
            const saved = readStoredProjects().find(project => project.id === currentProjectId).state;
            const co = saved.tracks.find(track => track.role === 'coAccomp');
            return { tracks: saved.tracks.map(track => [track.id, track.name]),
                notes: [0, 1, 2, co.id].map(id => saved.bars[0].tracksData[id][0].notes[0]),
                coCount: saved.tracks.filter(track => track.role === 'coAccomp').length };
        })()`);
        const singleBytes = Array.from(writeMidi({
            header: { format: 0, ticksPerBeat: 480 }, tracks: [midiTrack([60])]
        }));
        const single = await evaluate(`(async () => {
            const file = new File([new Uint8Array(${JSON.stringify(singleBytes)})], 'tunggal.mid');
            await importMidiFile({ files: [file], value: 'tunggal.mid' });
            const saved = readStoredProjects().find(project => project.id === currentProjectId).state;
            const co = saved.tracks.find(track => track.role === 'coAccomp');
            return { tracks: saved.tracks.map(track => track.name),
                angklungNote: saved.bars[0].tracksData[1][0].notes[0],
                coNote: saved.bars[0].tracksData[co.id][0].notes[0] };
        })()`);
        console.log(JSON.stringify({ fresh, qualityEditing, migration, reloaded, imported, single }));
        window.destroy();
        app.quit();
    }).catch(error => {
        console.error(error);
        app.exit(1);
    });
} else {
    const test = require('node:test');
    const assert = require('node:assert/strict');
    const { spawnSync } = require('node:child_process');
    const { parseMidi } = require('midi-file');
    const electron = require('electron');

    for (const editor of ['notasiangka.html', path.join('app', 'src', 'main', 'assets', 'notasiangka.html')]) {
    test(`${editor}: Accomp dan Co Accomp, kualitas, WAV, MIDI, migrasi dan impor`, () => {
        const result = spawnSync(electron, [__filename, path.join(__dirname, '..', editor)], {
            encoding: 'utf8', timeout: 120000
        });
        assert.ifError(result.error);
        assert.equal(result.status, 0, result.stderr);
        const { fresh, qualityEditing, migration, reloaded, imported, single } = JSON.parse(result.stdout.trim().split(/\r?\n/).pop());
        assert.deepEqual(fresh.names.slice(0, 2), ['Accomp', 'Co Accomp']);
        assert.deepEqual(fresh.ids, [0, 1]);
        assert.equal(fresh.input, 'gambang:1:major');
        assert.deepEqual(fresh.previewCalls.map(call => call.notes), [
            [76, 79, 84], [64, 67, 72],
            [62, 66, 69], [62, 65, 69], [74, 78, 81], [74, 77, 81]
        ]);
        for (const [main, co] of fresh.chordPairs) assert.deepEqual(co, main.map(note => note + 12));
        assert.deepEqual(fresh.degreeTwoInG, [[69, 73, 76], [69, 72, 76]]);
        assert.deepEqual(fresh.unchanged, [
            [57, 61, 62, 66], [57, 60, 62, 66], [59, 64, 68], [69, 74, 78]
        ]);
        const mainEvents = fresh.events.filter(event => event.id === 0);
        const coEvents = fresh.events.filter(event => event.id === 1);
        assert.deepEqual(coEvents.map(event => event.note), mainEvents.map(event => event.note + 12));
        assert.deepEqual(coEvents.map(event => event.sampler), mainEvents.map(event => event.sampler));
        assert.deepEqual(fresh.volumes, [0.8, 0.3]);
        const midi = parseMidi(Uint8Array.from(fresh.midi));
        const noteOns = track => track.filter(event => event.type === 'noteOn').map(event => event.noteNumber);
        assert.deepEqual(noteOns(midi.tracks[2]), noteOns(midi.tracks[1]).map(note => note + 12));
        assert.deepEqual(noteOns(midi.tracks[1]).slice(4), [62, 66, 69, 62, 65, 69]);
        assert.equal(midi.tracks[1].find(event => event.type === 'programChange').programNumber,
            midi.tracks[2].find(event => event.type === 'programChange').programNumber);
        const muted = parseMidi(Uint8Array.from(fresh.mutedMidi));
        assert.ok(noteOns(muted.tracks[1]).length > 0);
        assert.deepEqual(noteOns(muted.tracks[2]), []);
        assert.ok(fresh.peak > 0);
        assert.ok(fresh.maxDifference <= 1, 'WAV harus menggunakan sampel Gambang satu oktaf lebih tinggi');
        assert.deepEqual(qualityEditing, {
            immediate: ['gambang:2:minor', 1, '0', [62, 65, 69]],
            switchedBack: 'gambang:2:major', seventh: 'gambang:2:7',
            undone: 'gambang:2:minor', redone: 'gambang:2:7',
            subdivision: ['gambang:1:minor', 'gambang:2:maj7', '0'],
            coPreview: [74, 77, 81], pending: ['gambang:1:major', 'minor'],
            entered: ['gambang:1:major', 'gambang:3:minor', 'gambang:D:major']
        });
        assert.deepEqual(migration, { order: [0, 21, 2, 3, 5, 4], id: 21,
            original: 'gambang:C:minor', sizes: [4, 3], coCount: 1 });
        assert.deepEqual(reloaded, { order: migration.order, original: migration.original, coCount: 1 });
        assert.deepEqual(imported, { tracks: [[0, 'Accomp'], [3, 'Co Accomp'], [1, 'ANGKLUNG_1'], [2, 'CONTRA BASS']],
            notes: ['gambang:C:major', '1', '1', '0'], coCount: 1 });
        assert.deepEqual(single, { tracks: ['Accomp', 'Co Accomp', 'ANGKLUNG_1', 'CONTRA BASS'],
            angklungNote: '1', coNote: '0' });
    });
    }
}
