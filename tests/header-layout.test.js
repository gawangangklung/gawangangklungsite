const path = require('node:path');

if (process.versions.electron) {
    const { app, BrowserWindow } = require('electron');

    app.whenReady().then(async () => {
        const window = new BrowserWindow({
            show: false,
            webPreferences: { partition: 'header-layout-test' }
        });
        await window.loadFile(process.argv[2], { query: { new: '1' } });
        const contents = window.webContents;
        await contents.executeJavaScript(`(() => {
            const style = document.createElement('style');
            style.textContent = '.top-bar *, .top-bar { transition: none !important; }';
            document.head.appendChild(style);
            return document.fonts.ready;
        })()`);
        contents.debugger.attach('1.3');
        const results = [];
        for (const width of [320, 390, 768, 900, 960, 1200, 1280, 1440]) {
            await contents.debugger.sendCommand('Emulation.setDeviceMetricsOverride', {
                width, height: 900, deviceScaleFactor: 1, mobile: false
            });
            results.push(await contents.executeJavaScript(`(() => {
                const rect = element => {
                    const box = element.getBoundingClientRect();
                    return { left: box.left, right: box.right, top: box.top, bottom: box.bottom };
                };
                const brand = rect(document.querySelector('.header-brand-group'));
                const transport = rect(document.querySelector('.transport-group'));
                const tools = document.querySelector('.header-tools');
                const buttons = [...document.querySelectorAll('.top-bar button')];
                const buttonRects = buttons.map(rect);
                const problems = [];
                if (brand.right > transport.left + 0.5) problems.push('merek bertumpuk dengan pemutaran');
                if (${width} > 900) {
                    for (let i = 0; i < buttons.length; i++) {
                        const a = buttonRects[i];
                        if (a.left < 0 || a.right > ${width}) problems.push('tombol di luar layar');
                        for (const b of buttonRects.slice(i + 1)) {
                            if (a.left < b.right - 0.5 && b.left < a.right - 0.5 &&
                                a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5) {
                                problems.push('tombol saling bertumpuk');
                            }
                        }
                    }
                } else {
                    if (rect(tools).top < transport.bottom - 0.5) problems.push('baris alat bertumpuk');
                    tools.scrollLeft = tools.scrollWidth;
                    const preview = rect(document.getElementById('previewToggleBtn'));
                    const toolsRect = rect(tools);
                    if (preview.left < toolsRect.left - 0.5 || preview.right > toolsRect.right + 0.5) {
                        problems.push('preview tidak dapat dijangkau');
                    }
                    tools.scrollLeft = 0;
                }
                if (${width} >= 1280 && Math.abs((transport.left + transport.right) / 2 - ${width} / 2) > 0.5) {
                    problems.push('pemutaran tidak di tengah');
                }
                const icons = [...document.querySelectorAll('.top-icon-btn:not(.play-btn) svg')];
                if (icons.some(icon => Math.abs(icon.getBoundingClientRect().width - 20) > 0.5)) {
                    problems.push('ukuran ikon tidak selaras');
                }
                return { width: ${width}, problems };
            })()`));
        }
        const previewWorks = await contents.executeJavaScript(`(() => {
            const button = document.getElementById('previewToggleBtn');
            button.click();
            const active = document.body.classList.contains('preview-mode');
            button.click();
            return active && !document.body.classList.contains('preview-mode');
        })()`);
        const brandText = await contents.executeJavaScript(`({
            caption: document.querySelector('.brand-caption').textContent,
            credit: document.querySelector('.brand-credit').textContent
        })`);
        await window.loadFile(path.join(path.dirname(process.argv[2]), 'index.html'));
        const homeBrand = await contents.executeJavaScript(`({
            name: document.querySelector('.brand-name').textContent,
            caption: document.querySelector('.brand-caption').textContent,
            credit: document.querySelector('.brand-credit').textContent
        })`);
        console.log(JSON.stringify({ results, previewWorks, brandText, homeBrand }));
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

    for (const editor of ['notasiangka.html']) {
        test(`${editor}: header rapi dan kontrol dapat dijangkau`, () => {
            const result = spawnSync(electron, [__filename, path.join(root, editor)], {
                encoding: 'utf8',
                timeout: 120000
            });
            assert.ifError(result.error);
            assert.equal(result.status, 0, result.stderr);
            const output = JSON.parse(result.stdout.trim().split(/\r?\n/).pop());
            assert.deepEqual(output.results.filter(item => item.problems.length), []);
            assert.equal(output.previewWorks, true);
            assert.equal(output.brandText.caption, 'Aplikasi Partitur Angklung Daeng Soetigna');
            assert.equal(output.brandText.credit, 'Created by Ardian Sumarwan & Yan Ramadhan Gahinsah');
            assert.deepEqual(output.homeBrand, { name: 'Partads', ...output.brandText });
        });
    }
}
