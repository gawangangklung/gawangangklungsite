const path = require('node:path');

if (process.versions.electron) {
    const { app, BrowserWindow } = require('electron');

    app.whenReady().then(async () => {
        const window = new BrowserWindow({
            show: false,
            width: 1400,
            height: 900,
            webPreferences: { partition: 'notation-layout-test' }
        });
        await window.loadFile(process.argv[2], { query: { new: '1' } });
        window.webContents.debugger.attach('1.3');
        const failures = [];

        for (const media of ['screen', 'print']) {
            await window.webContents.debugger.sendCommand('Emulation.setEmulatedMedia', { media });
            const result = await window.webContents.executeJavaScript(`(() => {
                const failures = [];
                for (const { preview, trackId } of [false, true].flatMap(preview =>
                    [0, 2, 4].map(trackId => ({ preview, trackId })))) {
                    for (const count of [1, 2, 3, 4]) {
                        for (const octave of ['', '.', '..']) {
                            for (const staccato of [false, true]) {
                                state = createNewProjectState();
                                activeTrackId = trackId;
                                selectedBarIdx = 0;
                                selectedBeatIdx = 0;
                                const beat = state.bars[0].tracksData[trackId][1];
                                beat.notes = Array.from({ length: count }, (_, index) => String(index + 1));
                                beat.octs = beat.notes.map((_, index) => index === 0 ? octave : '');
                                beat.staccatos = beat.notes.map((_, index) => index === 0 && staccato);
                                state.bars[0].tracksData[trackId][0].notes = ['5'];
                                const otherTrack = trackId === 2 ? 3 : 2;
                                state.bars[0].tracksData[otherTrack][0].notes = ['5'];
                                addBarAfterSelected(false);
                                state.bars[1].tracksData[trackId][0].notes = ['6'];
                                state.bars[1].tracksData[otherTrack][0].notes = ['6'];
                                if (isPreviewMode !== preview) togglePreview(); else renderAll();

                                const cells = [...document.querySelectorAll('.beat-cell')]
                                    .filter(cell => cell.dataset.trackId === String(trackId));
                                const glyphs = cells.flatMap(cell => [...cell.querySelectorAll('.note-glyph')]);
                                const tops = glyphs.map(glyph => glyph.getBoundingClientRect().top);
                                const cell = cells.find(item => item.dataset.barIndex === '0' && item.dataset.beatIndex === '1');
                                const lane = cell.closest('.track-lane');
                                const laneTop = lane.getBoundingClientRect().top;
                                const dot = cell.querySelector('.dot-above');
                                const hat = cell.querySelector('.staccato-hat');
                                const problems = [];
                                if (Math.max(...tops) - Math.min(...tops) > 0.5) problems.push('nada tidak sejajar');
                                if (dot && dot.getBoundingClientRect().top < laneTop) problems.push('titik keluar dari track');
                                if (hat && hat.getBoundingClientRect().top < laneTop) problems.push('staccato keluar dari track');
                                if (count > 1) {
                                    const cellTop = cell.getBoundingClientRect().top;
                                    const beam = cellTop + parseFloat(getComputedStyle(cell, '::before').top);
                                    if (dot && dot.getBoundingClientRect().top < beam + 2 - 0.5) problems.push('titik bertabrakan dengan garis');
                                    if (hat && hat.getBoundingClientRect().bottom > beam + 0.5) problems.push('staccato bukan di atas garis');
                                    if (count === 3) {
                                        const label = getComputedStyle(cell, '::after');
                                        const labelTop = cellTop + parseFloat(label.top);
                                        const labelBottom = labelTop + parseFloat(label.height);
                                        if (labelTop < laneTop) problems.push('angka triol keluar dari track');
                                        if (hat && labelBottom > hat.getBoundingClientRect().top + 0.5) problems.push('angka triol bertabrakan dengan staccato');
                                    }
                                } else if (dot && hat && hat.getBoundingClientRect().bottom > dot.getBoundingClientRect().top + 0.5) {
                                    problems.push('staccato bertabrakan dengan titik');
                                }
                                if (problems.length) failures.push({ preview, trackId, count, octave, staccato, problems });
                            }
                            }
                        }
                    }
                return failures;
            })()`);
            failures.push(...result.map(failure => ({ media, ...failure })));
        }
        console.log(JSON.stringify(failures));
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
        test(`${editor}: nada tetap sejajar dengan titik dan staccato`, () => {
            const result = spawnSync(electron, [__filename, path.join(root, editor)], {
                encoding: 'utf8',
                timeout: 120000
            });
            assert.ifError(result.error);
            assert.equal(result.status, 0, result.stderr);
            const output = result.stdout.trim().split(/\r?\n/).pop();
            assert.deepEqual(JSON.parse(output), []);
        });
    }
}
