const path = require('node:path');

if (process.versions.electron) {
    const { app, BrowserWindow } = require('electron');

    app.whenReady().then(async () => {
        const window = new BrowserWindow({
            show: false,
            width: 1200,
            height: 900,
            webPreferences: { partition: 'repeat-render-test' }
        });
        await window.loadFile(process.argv[2], { query: { new: '1' } });
        const contents = window.webContents;
        await contents.executeJavaScript(`(() => {
            state = createNewProjectState();
            state.birama = '6/8';
            state.tracks.forEach(track => {
                const beats = state.bars[0].tracksData[track.id];
                while (beats.length < 6) beats.push(emptyBeat());
            });
            const beats = state.bars[0].tracksData[2];
            beats.forEach(beat => { beat.notes = ['1', '2', '3', '4']; });
            beats[0].staccatos = [true, false, false, false];
            beats[0].octs = ['.', '', '', ''];
            activeTrackId = 2;
            applyBarProp('repeatStart');
            applyBarProp('repeatEnd');
            togglePreview();
        })()`);
        contents.debugger.attach('1.3');
        await contents.debugger.sendCommand('Emulation.setEmulatedMedia', { media: 'print' });
        await contents.debugger.sendCommand('Emulation.setDeviceMetricsOverride', {
            width: 755, height: 1056, deviceScaleFactor: 1, mobile: false
        });
        const layout = await contents.executeJavaScript(`(() => {
            const bar = document.querySelector('.bar-unit');
            const box = bar.getBoundingClientRect();
            const mark = getComputedStyle(bar, '::after');
            const rightBorder = parseFloat(getComputedStyle(bar).borderRightWidth);
            const markLeft = box.right - rightBorder - parseFloat(mark.right) - parseFloat(mark.width);
            const glyphs = [...bar.querySelectorAll('.note-glyph')].map(glyph => glyph.getBoundingClientRect());
            return {
                start: bar.classList.contains('repeat-start'),
                end: bar.classList.contains('repeat-end-right'),
                borderStyle: getComputedStyle(bar).borderRightStyle,
                marker: mark.content,
                fits: glyphs.every(glyph => glyph.left >= box.left && glyph.right <= markLeft + 0.5)
            };
        })()`);
        const pdf = await contents.printToPDF({ preferCSSPageSize: true, printBackground: false });
        const audio = await contents.executeJavaScript(`(async () => {
            await Tone.loaded();
            state = createNewProjectState();
            state.bpm = 240;
            state.bars[0].repeatStart = true;
            state.bars[0].repeatEnd = true;
            state.bars[0].tracksData[2][0].notes = ['1'];
            state.bars[0].tracksData[2][0].staccatos = [true];
            const blob = await createAudioFile([state.tracks.find(track => track.id === 2)]);
            const data = new DataView(await blob.arrayBuffer());
            const peak = start => {
                let result = 0;
                for (let frame = start * 44100; frame < (start + 0.03) * 44100; frame++) {
                    for (let channel = 0; channel < 2; channel++) {
                        result = Math.max(result, Math.abs(data.getInt16(44 + 4 * frame + 2 * channel, true)));
                    }
                }
                return result;
            };
            return { duration: (data.byteLength - 44) / (44100 * 4), first: peak(0), second: peak(1) };
        })()`);
        console.log(JSON.stringify({ layout, audio, isPdf: pdf.subarray(0, 5).toString() === '%PDF-' }));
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
    for (const editor of ['notasiangka.html']) {
    test(`${editor}: tanda ulang terlihat pada PDF dan audio WAV mengulang bagian yang ditandai`, () => {
        const result = spawnSync(electron, [__filename, path.resolve(__dirname, '..', editor)], { encoding: 'utf8', timeout: 120000 });
        assert.ifError(result.error);
        assert.equal(result.status, 0, result.stderr);
        const output = JSON.parse(result.stdout.trim().split(/\r?\n/).pop());
        assert.deepEqual(output.layout, {
            start: true, end: true, borderStyle: 'double', marker: '":"', fits: true
        });
        assert.equal(output.isPdf, true);
        assert.ok(output.audio.duration >= 2 && output.audio.duration < 2.001);
        assert.ok(output.audio.first > 0 && output.audio.second > 0, 'kedua pengulangan harus terdengar');
    });
    }
}
