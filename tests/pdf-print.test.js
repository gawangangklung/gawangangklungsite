const path = require('node:path');
const zlib = require('node:zlib');

function* getFlateStreams(pdf) {
    const text = pdf.toString('latin1');
    const objects = /\b\d+ 0 obj\s*<<((?:(?!endobj)[\s\S])*?)>>\s*stream\r?\n/g;
    for (let match; (match = objects.exec(text));) {
        const length = match[1].match(/\/Length\s+(\d+)\b/);
        if (!length) throw new Error('Panjang stream PDF tidak ditemukan');
        const start = objects.lastIndex;
        const end = start + Number(length[1]);
        if (end > pdf.length) throw new Error('Stream PDF terpotong');
        objects.lastIndex = end;
        if (/\/Filter\s*\/FlateDecode\b/.test(match[1])) {
            yield zlib.inflateSync(pdf.subarray(start, end)).toString('latin1');
        }
    }
}

function getBeamRectangles(pdf) {
    const rectangles = [];
    for (const content of getFlateStreams(pdf)) {
        const pattern = /\.0941 \.0941 \.1059 RG \.0941 \.0941 \.1059 rg\s+(?:\/G\d+ gs\s+)?([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+) re\s+f/g;
        for (const match of content.matchAll(pattern)) {
            rectangles.push(match.slice(1).map(Number));
        }
    }
    return rectangles;
}

function countWatermarkPaints(pdf) {
    const text = pdf.toString('latin1');
    const alphaObject = [...text.matchAll(/(\d+) 0 obj\s*<<((?:(?!endobj)[\s\S])*?)>>\s*endobj/g)]
        .find(match => {
            const alpha = match[2].match(/\/ca\s+([\d.]+)/);
            return alpha && Math.abs(Number(alpha[1]) - 0.08) < 0.002;
        });
    if (!alphaObject) return 0;
    const resource = text.match(new RegExp(`/([A-Za-z0-9]+)\\s+${alphaObject[1]} 0 R`));
    if (!resource) return 0;
    let count = 0;
    for (const content of getFlateStreams(pdf)) {
        count += [...content.matchAll(new RegExp(`/${resource[1]} gs`, 'g'))].length;
    }
    return count;
}

if (process.versions.electron) {
    const { app, BrowserWindow } = require('electron');

    app.whenReady().then(async () => {
        const window = new BrowserWindow({
            show: false,
            width: 1200,
            height: 900,
            webPreferences: { partition: 'pdf-print-test' }
        });
        await window.loadFile(process.argv[2], { query: { new: '1' } });
        const contents = window.webContents;
        const screenWatermark = await contents.executeJavaScript(
            "getComputedStyle(document.body, '::after').content"
        );
        contents.debugger.attach('1.3');
        await contents.debugger.sendCommand('Emulation.setEmulatedMedia', { media: 'print' });
        await contents.debugger.sendCommand('Emulation.setDeviceMetricsOverride', {
            width: 755, height: 1056, deviceScaleFactor: 1, mobile: false
        });
        const results = [];
        for (const [bars, mode] of [
            [16, 'plain'], [16, 'marked'], [32, 'plain'], [16, 'dense6'], [16, 'chords'], [1, 'beams']
        ]) {
            const layout = await contents.executeJavaScript(`(() => {
                state = createNewProjectState();
                zoomLevel = 0.5;
                if (${JSON.stringify(mode)} === 'dense6') {
                    state.birama = '6/8';
                    state.tracks.forEach(track => {
                        while (state.bars[0].tracksData[track.id].length < 6) {
                            state.bars[0].tracksData[track.id].push(emptyBeat());
                        }
                    });
                }
                while (state.bars.length < ${bars}) appendEmptyBarForDragCopy();
                state.bars.forEach((bar, barIdx) => state.tracks.forEach(track => {
                    const beats = bar.tracksData[track.id];
                    if (${JSON.stringify(mode)} !== 'beams' || track.id === 2) beats[0].notes = ['1'];
                    if (${JSON.stringify(mode)} === 'dense6') {
                        beats.forEach(beat => { beat.notes = ['1', '2', '3', '4']; });
                    } else if (${JSON.stringify(mode)} === 'chords' && track.instrument === 'gambang') {
                        beats.forEach(beat => {
                            beat.notes = ['gambang:F#:maj7', 'gambang:C#:maj7', 'gambang:G#:maj7', 'gambang:D#:maj7'];
                        });
                    } else if (${JSON.stringify(mode)} === 'beams' && track.id === 2) {
                        beats[0].notes = ['1', '2'];
                        beats[1].notes = ['1', '2', '3'];
                        beats[2].notes = ['1', '2', '3', '4'];
                    } else if (${JSON.stringify(mode)} === 'marked' && barIdx === 0 && track.id === 0) {
                        beats[0].octs = [','];
                    } else if (${JSON.stringify(mode)} === 'marked' && barIdx === 0 && track.id === 2) {
                        beats[1].notes = ['1', '2', '3'];
                        beats[1].octs = ['.', '', ''];
                        beats[1].staccatos = [true, false, false];
                    }
                }));
                if (!isPreviewMode) togglePreview(); else renderAll();
                const items = [...document.querySelectorAll('.bar-unit')];
                const rows = [];
                for (const item of items) {
                    const { top, bottom } = item.getBoundingClientRect();
                    const row = rows.find(entry => Math.abs(entry.top - top) < 0.5);
                    if (row) {
                        row.count++;
                        row.bottom = Math.max(row.bottom, bottom);
                    } else rows.push({ top, bottom, count: 1 });
                }
                const problems = [];
                for (const item of items) {
                    const barRect = item.getBoundingClientRect();
                    const tag = item.querySelector('.bar-number-tag').getBoundingClientRect();
                    if (tag.top < barRect.top) problems.push('nomor bar di luar birama');
                    for (const lane of item.querySelectorAll('.track-lane')) {
                        const laneRect = lane.getBoundingClientRect();
                        const cells = [...lane.querySelectorAll('.beat-cell')];
                        for (let index = 1; index < cells.length; index++) {
                            const left = cells[index - 1].querySelector('.note-glyph:last-child');
                            const right = cells[index].querySelector('.note-glyph');
                            if (left && right && left.getBoundingClientRect().right > right.getBoundingClientRect().left + 0.5) {
                                problems.push('nada antarketukan bertumpuk');
                            }
                        }
                        for (const annotation of lane.querySelectorAll('.dot-below, .dynamic-mark')) {
                            if (annotation.getBoundingClientRect().bottom > laneRect.bottom + 0.5) {
                                problems.push('tanda bawah keluar dari track');
                            }
                        }
                    }
                    for (const cell of item.querySelectorAll('.beat-cell')) {
                        const cellRect = cell.getBoundingClientRect();
                        const glyphs = [...cell.querySelectorAll('.note-glyph')];
                        for (const [index, glyph] of glyphs.entries()) {
                            const rect = glyph.getBoundingClientRect();
                            if (glyph.scrollWidth > glyph.clientWidth + 1 ||
                                rect.left < cellRect.left - 0.5 || rect.right > cellRect.right + 0.5 ||
                                rect.right > barRect.right + 0.5) problems.push('nada terpotong');
                            if (index && glyphs[index - 1].getBoundingClientRect().right > rect.left + 0.5) {
                                problems.push('nada bertumpuk');
                            }
                        }
                    }
                }
                return {
                    rows: rows.map(row => row.count), problems,
                    rowGaps: rows.slice(1).map((row, index) => row.top - rows[index].bottom),
                    barCount: items.length,
                    rowEnds: items.filter(item => item.classList.contains('print-last-in-row')).length,
                    watermark: {
                        content: getComputedStyle(document.body, '::after').content,
                        opacity: getComputedStyle(document.body, '::after').opacity,
                        transform: getComputedStyle(document.body, '::after').transform
                    }
                };
            })()`);
            const pdf = await contents.printToPDF({ preferCSSPageSize: true, printBackground: false });
            const text = pdf.toString('latin1');
            const beams = mode === 'beams' ? [
                getBeamRectangles(pdf),
                getBeamRectangles(await contents.printToPDF({ preferCSSPageSize: true, printBackground: true }))
            ] : null;
            results.push({
                bars, mode, layout, beams, watermarkPaints: countWatermarkPaints(pdf),
                pages: (text.match(/\/Type\s*\/Page\b/g) || []).length,
                media: text.match(/\/MediaBox\s*\[[^\]]+\]/)?.[0]
            });
        }
        console.log(JSON.stringify({ results, screenWatermark }));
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
        test(`${editor}: PDF Letter menggunakan ruang halaman dan menjaga notasi`, () => {
            const result = spawnSync(electron, [__filename, path.join(root, editor)], {
                encoding: 'utf8',
                timeout: 120000
            });
            assert.ifError(result.error);
            assert.equal(result.status, 0, result.stderr);
            const { results: cases, screenWatermark } = JSON.parse(result.stdout.trim().split(/\r?\n/).pop());
            assert.equal(screenWatermark, 'none');
            assert.deepEqual(cases.map(item => item.pages), [1, 1, 2, 1, 1, 1]);
            for (const item of cases) {
                assert.equal(item.media, '/MediaBox [0 0 612 792]');
                assert.equal(item.layout.barCount, item.bars);
                assert.deepEqual(item.layout.rows, Array.from({ length: Math.ceil(item.bars / 5) },
                    (_, index) => Math.min(5, item.bars - index * 5)));
                assert.equal(item.layout.rowEnds, Math.ceil(item.bars / 5));
                assert.ok(item.layout.rowGaps.every(gap => gap >= 15), 'garis birama antarbaris harus terpisah');
                assert.deepEqual(item.layout.problems, []);
                assert.equal(item.layout.watermark.content, '"Partads"');
                assert.equal(item.layout.watermark.opacity, '0.08');
                assert.notEqual(item.layout.watermark.transform, 'none');
                assert.equal(item.watermarkPaints, item.pages, 'watermark harus tercetak di setiap halaman');
            }
            const beams = cases.find(item => item.mode === 'beams').beams;
            for (const rectangles of beams) {
                assert.equal(rectangles.length, 4, 'garis pecahan harus tercetak hitam');
                const [eighth, triplet, sixteenth1, sixteenth2] = rectangles;
                assert.ok(eighth[2] < triplet[2] && triplet[2] < sixteenth1[2]);
                assert.equal(sixteenth1[0], sixteenth2[0]);
                assert.equal(sixteenth1[2], sixteenth2[2]);
                assert.ok(sixteenth1[1] < sixteenth2[1], 'dua garis pecahan empat harus terpisah');
            }
        });
    }
}
