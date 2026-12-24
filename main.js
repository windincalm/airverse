const { app, BrowserWindow, Menu, shell, protocol, net, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const { Readable } = require('stream');

// 自定义协议：固定 origin（app://local），数据不再绑定安装路径
// 这样即使把程序目录改名/搬家/换盘，笔记也不会丢。
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true
    }
  }
]);

const USER_DIR = path.join(app.getPath('userData'), 'data');
try { fs.mkdirSync(USER_DIR, { recursive: true }); } catch (e) {}

// 媒体文件目录（图片/视频），与笔记同放 userData，搬家不丢
const MEDIA_DIR = path.join(app.getPath('userData'), 'media');
try { fs.mkdirSync(MEDIA_DIR, { recursive: true }); } catch (e) {}

const MAX_MEDIA_BYTES = 200 * 1024 * 1024; // 单个媒体上限 200MB

// 内容安全策略：脚本只能来自应用自身，禁掉内联脚本与 object/base。
// style 仍需要 'unsafe-inline'：界面里大量使用 style="..." 属性，
// 这条只影响样式注入，不影响脚本执行边界。
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' app: data:",
  "media-src 'self' app:",
  "connect-src 'self' app:",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'"
].join("; ");

const MIME_MAP = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.webp': 'image/webp', '.bmp': 'image/bmp',
  '.svg': 'image/svg+xml', '.avif': 'image/avif',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.ogv': 'video/ogg',
  '.ogg': 'video/ogg', '.mov': 'video/quicktime', '.m4v': 'video/mp4',
  '.mkv': 'video/x-matroska'
};
function mimeOf(name) {
  return MIME_MAP[path.extname(String(name)).toLowerCase()] || 'application/octet-stream';
}

const VIDEO_EXT = /\.(mp4|webm|ogv|ogg|mov|m4v|mkv)$/i;
const IMAGE_EXT = /\.(png|jpe?g|gif|webp|bmp|svg|avif)$/i;

// 笔记正文直接落成 JSON 文件：原子写（.tmp -> rename），不依赖浏览器存储的异步刷盘
const NOTES_FILE = path.join(app.getPath('userData'), 'notes.json');
let storeBroken = false;

ipcMain.handle('store:get', async () => {
  let raw;
  try {
    raw = fs.readFileSync(NOTES_FILE, 'utf8');
  } catch (e) {
    if (e && e.code === 'ENOENT') return []; // 文件不存在 = 首次运行，正常
    storeBroken = true;                     // 存在但读不到（权限/占用）：同样禁止覆盖
    return [];
  }
  try {
    const data = JSON.parse(raw);
    return Array.isArray(data) ? data : [];
  } catch (e) {
    // 文件存在但解析失败：先留证，禁止后续覆盖
    storeBroken = true;
    try { fs.copyFileSync(NOTES_FILE, NOTES_FILE + '.bad-' + Date.now()); } catch (e2) {}
    return [];
  }
});

ipcMain.handle('store:set', async (event, data) => {
  if (storeBroken) return false; // 拒绝覆盖已损坏的库
  try {
    const tmp = NOTES_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data), 'utf8');
    if (fs.existsSync(NOTES_FILE)) {
      try { fs.copyFileSync(NOTES_FILE, NOTES_FILE + '.bak'); } catch (e) {}
    }
    fs.renameSync(tmp, NOTES_FILE);
    return true;
  } catch (e) {
    return false;
  }
});

ipcMain.handle('store:path', async () => NOTES_FILE);

// 保存粘贴/选择的媒体文件，返回可直接引用的 URL
ipcMain.handle('media:save', async (event, payload) => {
  try {
    const name = String(payload && payload.name || 'file');
    const buf = Buffer.from(payload.data);
    if (buf.length > MAX_MEDIA_BYTES) {
      return { ok: false, error: '文件超过 200MB，请先压缩或转码' };
    }
    let ext = path.extname(name).toLowerCase();
    if (!IMAGE_EXT.test(ext) && !VIDEO_EXT.test(ext)) ext = '.bin';
    const file = Date.now().toString(36) + Math.random().toString(36).slice(2, 8) + ext;
    fs.writeFileSync(path.join(MEDIA_DIR, file), buf);
    return {
      ok: true,
      file: file,
      url: 'app://local/media/' + file,
      kind: VIDEO_EXT.test(ext) ? 'video' : 'image'
    };
  } catch (e) {
    return { ok: false, error: String(e && e.message || e) };
  }
});

// 按路径导入媒体（拖拽 / 命令行用），复制进媒体目录
ipcMain.handle('media:import', async (event, filePath) => {
  try {
    const src = String(filePath || '');
    const st = fs.statSync(src);
    if (!st.isFile()) return { ok: false, error: 'not a file' };
    if (st.size > MAX_MEDIA_BYTES) {
      return { ok: false, error: '文件超过 200MB，请先压缩或转码' };
    }
    const ext = path.extname(src).toLowerCase();
    if (!IMAGE_EXT.test(ext) && !VIDEO_EXT.test(ext)) return { ok: false, error: 'unsupported type' };
    const file = Date.now().toString(36) + Math.random().toString(36).slice(2, 8) + ext;
    fs.copyFileSync(src, path.join(MEDIA_DIR, file));
    return {
      ok: true, file: file, url: 'app://local/media/' + file,
      kind: VIDEO_EXT.test(ext) ? 'video' : 'image', size: st.size
    };
  } catch (e) {
    return { ok: false, error: String(e && e.message || e) };
  }
});

// 导出到用户选择的文件夹：Markdown + media/
ipcMain.handle('export:folder', async (event, payload) => {
  try {
    let dir = payload && typeof payload.dir === 'string' ? payload.dir : '';
    if (dir) {
      try { fs.mkdirSync(dir, { recursive: true }); } catch (e) { dir = ''; }
    }
    if (!dir) {
      const parent = win || BrowserWindow.getAllWindows()[0];
      const res = await dialog.showOpenDialog(parent, {
        title: '选择导出文件夹',
        buttonLabel: '导出到这里',
        properties: ['openDirectory', 'createDirectory']
      });
      if (res.canceled || !res.filePaths || !res.filePaths.length) return { ok: false, canceled: true };
      dir = res.filePaths[0];
    }
    const stamp = new Date().toISOString().slice(0, 10);
    const safeName = (payload && typeof payload.filename === 'string' && payload.filename.trim())
      ? path.basename(payload.filename.trim()).replace(/[\\/:*?"<>|]/g, '_')
      : 'airverse-' + stamp + '.md';
    const mdPath = path.join(dir, safeName);
    fs.writeFileSync(mdPath, String(payload.markdown || ''), 'utf8');

    const files = Array.isArray(payload.files) ? payload.files : [];
    let copied = 0;
    if (files.length) {
      const mdir = path.join(dir, 'media');
      fs.mkdirSync(mdir, { recursive: true });
      files.forEach(function (f) {
        try {
          const safe = path.basename(f);
          const src = path.join(MEDIA_DIR, safe);
          if (fs.existsSync(src)) { fs.copyFileSync(src, path.join(mdir, safe)); copied++; }
        } catch (e) {}
      });
    }
    return { ok: true, dir: dir, md: mdPath, media: copied };
  } catch (e) {
    return { ok: false, error: String(e && e.message || e) };
  }
});

let win = null;

function createWindow() {
  const stateFile = path.join(app.getPath('userData'), 'window.json');
  let st = { width: 1180, height: 820, x: undefined, y: undefined, maximized: false };
  try { Object.assign(st, JSON.parse(fs.readFileSync(stateFile, 'utf8'))); } catch (e) {}

  const disp = require('electron').screen.getPrimaryDisplay();
  const wa = disp.workArea;
  st.width = Math.min(st.width, wa.width - 24);
  st.height = Math.min(st.height, wa.height - 24);
  if (typeof st.x !== 'number' || st.x < wa.x || st.x > wa.x + wa.width - 120) st.x = wa.x + Math.round((wa.width - st.width) / 2);
  if (typeof st.y !== 'number' || st.y < wa.y || st.y > wa.y + wa.height - 120) st.y = wa.y + Math.round((wa.height - st.height) / 2);

  win = new BrowserWindow({
    width: st.width,
    height: st.height,
    x: st.x,
    y: st.y,
    minWidth: 720,
    minHeight: 520,
    backgroundColor: '#f6f6f4',
    title: 'airverse',
    icon: path.join(__dirname, 'icon.ico'),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false
    }
  });

  if (st.maximized) win.maximize();

  win.loadURL('app://local/index.html');
  win.once('ready-to-show', () => win.show());

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    // 只把网页交给系统浏览器；file:、ms-*: 等协议可能直接拉起本机程序
    if (!url.startsWith('app://local/')) {
      e.preventDefault();
      if (/^https?:/i.test(url)) shell.openExternal(url);
    }
  });

  const saveState = () => {
    if (!win || win.isDestroyed()) return;
    const b = win.getNormalBounds();
    try {
      fs.writeFileSync(stateFile, JSON.stringify({
        width: b.width, height: b.height, x: b.x, y: b.y, maximized: win.isMaximized()
      }));
    } catch (e) {}
  };
  win.on('close', saveState);
  win.on('closed', () => { win = null; });

  win.webContents.on('before-input-event', (event, input) => {
    if (input.control && input.shift && input.key.toLowerCase() === 'e') {
      win.webContents.executeJavaScript(
        "document.querySelector('#moreBtn') && document.querySelector('#moreBtn').click();"
      );
    }
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  });

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);

    // app://local/<file> → 应用目录下的静态文件
    protocol.handle('app', async (request) => {
      const u = new URL(request.url);
      let rel;
      try {
        rel = decodeURIComponent(u.pathname);
      } catch (e) {
        return new Response('bad request', { status: 400 });
      }

      // 媒体目录：支持 Range（视频拖进度条不用重读整片）
      if (rel.indexOf('/media/') === 0) {
        const name = path.basename(rel.slice('/media/'.length));
        const target = path.join(MEDIA_DIR, name);
        let st;
        try { st = fs.statSync(target); } catch (e) { return new Response('not found', { status: 404 }); }
        if (!st.isFile()) return new Response('not found', { status: 404 });

        const isHead = request.method === 'HEAD';
        const type = mimeOf(name);
        const rangeHeader = request.headers.get('range');
        if (rangeHeader) {
          const m = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
          if (m) {
            let start = m[1] === '' ? NaN : parseInt(m[1], 10);
            let end = m[2] === '' ? NaN : parseInt(m[2], 10);
            if (isNaN(start)) { start = st.size - (isNaN(end) ? 0 : end); end = st.size - 1; }
            if (isNaN(end) || end >= st.size) end = st.size - 1;
            if (start < 0) start = 0;
            if (start > end) {
              return new Response('range not satisfiable', {
                status: 416,
                headers: { 'Content-Range': 'bytes */' + st.size }
              });
            }
            const headers = {
              'Content-Type': type,
              'Content-Length': String(end - start + 1),
              'Content-Range': 'bytes ' + start + '-' + end + '/' + st.size,
              'Accept-Ranges': 'bytes'
            };
            if (isHead) return new Response(null, { status: 206, headers: headers });
            const partStream = fs.createReadStream(target, { start: start, end: end });
            partStream.on('error', function () { try { partStream.destroy(); } catch (e) {} });
            if (request.signal) {
              request.signal.addEventListener('abort', function () { try { partStream.destroy(); } catch (e) {} });
            }
            return new Response(Readable.toWeb(partStream), { status: 206, headers: headers });
          }
        }
        const fullHeaders = {
          'Content-Type': type,
          'Content-Length': String(st.size),
          'Accept-Ranges': 'bytes'
        };
        if (isHead) return new Response(null, { status: 200, headers: fullHeaders });
        const fullStream = fs.createReadStream(target);
        fullStream.on('error', function () { try { fullStream.destroy(); } catch (e) {} });
        if (request.signal) {
          request.signal.addEventListener('abort', function () { try { fullStream.destroy(); } catch (e) {} });
        }
        return new Response(Readable.toWeb(fullStream), { status: 200, headers: fullHeaders });
      }

      if (!rel || rel === '/') rel = '/index.html';
      const baseDir = path.normalize(__dirname);
      const target = path.normalize(path.join(__dirname, rel));
      if (target !== baseDir && target.indexOf(baseDir + path.sep) !== 0) {
        return new Response('forbidden', { status: 403 });
      }
      const res = await net.fetch(pathToFileURL(target).toString());
      const headers = new Headers(res.headers);
      headers.set('Content-Security-Policy', CSP);
      headers.set('X-Content-Type-Options', 'nosniff');
      return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
    });

    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
