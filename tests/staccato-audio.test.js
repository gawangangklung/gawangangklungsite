const path = require('node:path');

if (process.versions.electron) {
    const { app, BrowserWindow } = require('electron');

    app.whenReady().then(async () => {
        const window = new BrowserWindow({
            show: false,
            webPreferences: { partition: 'staccato-audio-test' }
        });
        await window.loadFile(process.argv[2], { query: { new: '1' } });
        const result = await window.webContents.executeJavaScript(`(async () => {
                await Tone.loaded();
                state = createNewProjectState();
                state.bpm = 120;
                const track = state.tracks.find(item => item.id === 2);
                const beats = state.bars[0].tracksData[2];
                beats[0].notes = ['1'];
                beats[0].staccatos = [true];
                beats[1].notes = ['2'];
                const events = buildPlaybackEvents(60 / state.bpm, [track]).events;

                const blob = await createAudioFile([track]);
                const data = new DataView(await blob.arrayBuffer());
                const actualDuration = (data.byteLength - 44) / (44100 * 4);
                const context = new Tone.OfflineContext(2, actualDuration, 44100);
                let instrument;
                const angklung = await new Promise((resolve, reject) => {
                    instrument = createInstrument('angklung', {
                        context, onload: () => resolve(instrument), onerror: reject
                    });
                });
                for (const event of events) {
                    context.transport.schedule(at => {
                        angklung.triggerAttackRelease(
                            event.note, event.duration, at, getTrackVelocity(event.track, event.velocity)
                        );
                    }, event.time);
                }
                context.transport.start(0);
                const reference = await context.render();
                let maxDifference = 0;
                for (let frame = 0; frame < reference.length; frame++) {
                    for (let channel = 0; channel < 2; channel++) {
                        const value = Math.max(-1, Math.min(1, reference.getChannelData(channel)[frame]));
                        const expected = Math.trunc(value < 0 ? value * 32768 : value * 32767);
                        const actual = data.getInt16(44 + 4 * frame + 2 * channel, true);
                        maxDifference = Math.max(maxDifference, Math.abs(actual - expected));
                    }
                }
                angklung.dispose();
                context.dispose();
                return {
                    actualDuration,
                    maxDifference,
                    events: events.map(({ duration, sampler }) => ({ duration, sampler }))
                };
        })()`);
        console.log(JSON.stringify(result));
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
    const electron = require('electron');
    const root = path.resolve(__dirname, '..');

    for (const editor of [
        'notasiangka.html',
        path.join('app', 'src', 'main', 'assets', 'notasiangka.html')
    ]) {
        test(`${editor}: WAV memakai sampel MP3 Angklung untuk nada normal dan staccato`, () => {
            const result = spawnSync(electron, [__filename, path.join(root, editor)], {
                encoding: 'utf8',
                timeout: 120000
            });
            assert.ifError(result.error);
            assert.equal(result.status, 0, result.stderr);
            const output = JSON.parse(result.stdout.trim().split(/\r?\n/).pop());
            assert.equal(output.events.length, 2);
            assert.ok(output.events.every(event => event.sampler === 'angklung'));
            assert.equal(output.events[0].duration, 0.1);
            assert.ok(output.events[1].duration > output.events[0].duration);
            assert.ok(output.actualDuration > 0);
            assert.ok(output.maxDifference <= 1, 'WAV harus cocok dengan sampel MP3 Angklung per nada');
        });
    }
}
