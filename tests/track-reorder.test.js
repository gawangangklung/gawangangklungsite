const path = require('node:path');

if (process.versions.electron) {
    const { app, BrowserWindow } = require('electron');

    app.whenReady().then(async () => {
        const window = new BrowserWindow({
            show: false,
            width: 1200,
            height: 900,
            webPreferences: { partition: 'track-reorder-test' }
        });
        await window.loadFile(process.argv[2], { query: { new: '1' } });
        const contents = window.webContents;
        const evaluate = code => contents.executeJavaScript(code);
        contents.debugger.attach('1.3');
        const send = (method, params) => contents.debugger.sendCommand(method, params);
        const point = (selector, vertical) => evaluate(`(() => {
            const rect = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
            return { x: rect.x + rect.width / 2, y: rect.y + rect.height * ${vertical} };
        })()`);
        async function mouseDrag(source, target) {
            await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...source });
            await send('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', buttons: 1, clickCount: 1, ...source });
            await send('Input.dispatchMouseEvent', { type: 'mouseMoved', button: 'left', buttons: 1, ...target });
            const marker = await evaluate("document.querySelectorAll('.track-reorder-before, .track-reorder-after').length");
            await send('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', buttons: 0, clickCount: 1, ...target });
            return marker;
        }

        await evaluate(`(() => {
            state = createNewProjectState();
            activeTrackId = 2;
            historyStack = [];
            redoStack = [];
            for (const [id, note] of [[2, '1'], [3, '2'], [5, '3']]) {
                state.bars[0].tracksData[id][0].notes = [note];
            }
            dragCopySelection = { trackId: 2, startAbs: 0, endAbs: 0 };
            renderAll();
        })()`);
        const marker = await mouseDrag(
            await point('.track-item[data-track-id="2"] .track-reorder-handle', 0.5),
            await point('.track-item[data-track-id="5"]', 0.9)
        );
        const dragged = await evaluate(`(() => {
            const order = state.tracks.map(track => track.id);
            const notes = [2, 3, 5].map(id => state.bars[0].tracksData[id][0].notes[0]);
            const selection = dragCopySelection && dragCopySelection.trackId;
            const active = activeTrackId;
            togglePreview();
            const preview = [...document.querySelectorAll('.bar-unit:first-child .track-lane')]
                .map(lane => Number(lane.querySelector('.beat-cell').dataset.trackId));
            togglePreview();
            undo();
            const undone = state.tracks.map(track => track.id);
            redo();
            return { order, notes, selection, active, preview, undone, redone: state.tracks.map(track => track.id) };
        })()`);

        const historyBeforeInvalid = await evaluate('historyStack.length');
        await mouseDrag(
            await point('.track-item[data-track-id="2"] .track-reorder-handle', 0.5),
            await point('.track-item[data-track-id="4"]', 0.5)
        );
        const invalid = await evaluate('({ order: state.tracks.map(track => track.id), history: historyStack.length })');
        const keyboard = await evaluate(`(() => {
            const handle = document.querySelector('.track-item[data-track-id="2"] .track-reorder-handle');
            handle.focus();
            handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
            return { order: state.tracks.map(track => track.id), focus: document.activeElement.closest('.track-item').dataset.trackId };
        })()`);

        await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
        const source = await point('.track-item[data-track-id="5"] .track-reorder-handle', 0.5);
        const target = await point('.track-item[data-track-id="3"]', 0.1);
        await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [source] });
        await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [target] });
        await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await send('Emulation.setTouchEmulationEnabled', { enabled: false });
        const touch = await evaluate('state.tracks.map(track => track.id)');

        await evaluate(`(() => {
            dragCopySelection = { trackId: 2, startAbs: 0, endAbs: 0 };
            renderAll();
        })()`);
        await mouseDrag(
            await point('.track-item[data-track-id="2"] .track-name', 0.5),
            await point('.track-item[data-track-id="3"] .track-name', 0.5)
        );
        const copied = await evaluate('state.bars[0].tracksData[3][0].notes[0]');
        const url = await evaluate('saveProject(); location.href');
        await window.loadURL(url);
        const reloaded = await evaluate('({ order: state.tracks.map(track => track.id), copied: state.bars[0].tracksData[3][0].notes[0] })');
        console.log(JSON.stringify({ marker, dragged, historyBeforeInvalid, invalid, keyboard, touch, copied, reloaded }));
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
        test(`${editor}: urutan Angklung dengan mouse, sentuhan, dan keyboard`, () => {
            const result = spawnSync(electron, [__filename, path.join(root, editor)], {
                encoding: 'utf8',
                timeout: 120000
            });
            assert.ifError(result.error);
            assert.equal(result.status, 0, result.stderr);
            const actual = JSON.parse(result.stdout.trim().split(/\r?\n/).pop());
            const accompaniment = [0, 1];
            assert.equal(actual.marker, 1);
            assert.deepEqual(actual.dragged, {
                order: [...accompaniment, 3, 5, 2, 4], notes: ['1', '2', '3'], selection: 2, active: 2,
                preview: [3, 5, 2], undone: [...accompaniment, 2, 3, 5, 4], redone: [...accompaniment, 3, 5, 2, 4]
            });
            assert.deepEqual(actual.invalid.order, [...accompaniment, 3, 5, 2, 4]);
            assert.equal(actual.invalid.history, actual.historyBeforeInvalid);
            assert.deepEqual(actual.keyboard, { order: [...accompaniment, 3, 2, 5, 4], focus: '2' });
            assert.deepEqual(actual.touch, [...accompaniment, 5, 3, 2, 4]);
            assert.equal(actual.copied, '1');
            assert.deepEqual(actual.reloaded, { order: [...accompaniment, 5, 3, 2, 4], copied: '1' });
        });
    }
}
