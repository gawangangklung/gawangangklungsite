const { app, BrowserWindow, protocol, shell } = require('electron');
const path = require('path');
const fs = require('fs');

protocol.registerSchemesAsPrivileged([{
    scheme: 'hizarqi',
    privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        corsEnabled: true,
        stream: true
    }
}]);

const appRoot = path.resolve(__dirname);

function handleAppRequest(request, callback) {
    let requestUrl;
    try {
        requestUrl = new URL(request.url);
    } catch (error) {
        console.error('URL aplikasi tidak valid:', error);
        return callback({ statusCode: 400 });
    }

    if (requestUrl.hostname !== 'app') {
        return callback({ statusCode: 404 });
    }

    let relativePath;
    try {
        relativePath = decodeURIComponent(requestUrl.pathname).replace(/^[/\\]+/, '');
    } catch (error) {
        console.error('Jalur aset aplikasi tidak valid:', error);
        return callback({ statusCode: 400 });
    }

    if (!relativePath) {
        relativePath = 'index.html';
    }

    const filePath = path.resolve(appRoot, relativePath);
    const pathFromRoot = path.relative(appRoot, filePath);
    if (!pathFromRoot || pathFromRoot.startsWith('..') || path.isAbsolute(pathFromRoot)) {
        return callback({ statusCode: 404 });
    }

    if (!fs.existsSync(filePath)) {
        console.error(`Aset aplikasi tidak ditemukan: ${relativePath}`);
        return callback({ statusCode: 404 });
    }

    return callback({ path: filePath });
}

function createWindow() {
    const window = new BrowserWindow({
        width: 1440,
        height: 900,
        minWidth: 960,
        minHeight: 640,
        show: false,
        autoHideMenuBar: true,
        icon: path.join(__dirname, process.platform === 'darwin' ? 'icon.icns' : 'icon.ico'),
        webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true
        }
    });

    window.once('ready-to-show', () => window.show());
    window.webContents.setWindowOpenHandler(({ url }) => {
        if (url.startsWith('https://')) {
            shell.openExternal(url).catch(error => {
                console.error('Gagal membuka tautan eksternal:', error);
            });
        }
        return { action: 'deny' };
    });

    window.loadURL('hizarqi://app/index.html').catch(error => {
        console.error('Gagal membuka aplikasi Partads:', error);
        app.quit();
    });
}

app.setPath('userData', path.join(app.getPath('appData'), 'Hizarqi'));
app.setName('Partads');

app.whenReady().then(() => {
    protocol.registerFileProtocol('hizarqi', handleAppRequest);
    createWindow();
    app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
}).catch(error => {
    console.error('Gagal memulai aplikasi Partads:', error);
    app.exit(1);
});

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
});