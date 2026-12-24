const { app, BrowserWindow, nativeTheme, screen } = require('electron');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const out = path.resolve(process.argv[process.argv.length - 1]);
fs.mkdirSync(out, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const lines = [];
const log = (...a) => {
  const s = a
    .map((x) => (typeof x === 'string' ? x : JSON.stringify(x)))
    .join(' ');
  lines.push(s);
  console.log(s);
};
const shot = (name) => {
  const f = path.join(out, `${name}.png`);
  if (process.platform === 'darwin') execFileSync('screencapture', ['-x', f]);
  else if (process.platform === 'win32')
    execFileSync('powershell', [
      '-NoProfile',
      '-Command',
      `Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $i=New-Object System.Drawing.Bitmap $b.Width,$b.Height; $g=[System.Drawing.Graphics]::FromImage($i); $g.CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size); $i.Save('${f}')`,
    ]);
  else execFileSync('import', ['-window', 'root', f]);
};
const page = (label, bg, fg) =>
  'data:text/html;charset=utf-8,' +
  encodeURIComponent(
    `<body style="margin:0;height:100vh;background:${bg};color:${fg};font:14px sans-serif"><div style="padding:16px">${label}</div>`,
  );
const base = { frame: false, titleBarStyle: 'hidden', show: false };
const variants = [
  [
    'before',
    {
      transparent: true,
      vibrancy: 'under-window',
      visualEffectState: 'active',
    },
  ],
  ['opaque-default', { backgroundColor: '#141415' }],
  ['opaque-accent', { backgroundColor: '#141415', accentColor: '#5a5a62' }],
];
app.on('window-all-closed', () => {});
void app.whenReady().then(async () => {
  log(
    'os',
    process.platform,
    process.getSystemVersion(),
    'electron',
    process.versions.electron,
    'gpu',
    app.getGPUFeatureStatus(),
  );
  const { bounds, workArea } = screen.getPrimaryDisplay();
  log('display', bounds, workArea);
  for (const theme of ['dark', 'light']) {
    nativeTheme.themeSource = theme;
    const [bg, fg] =
      theme === 'dark' ? ['#141415', '#eee'] : ['#ffffff', '#111'];
    for (const [bn, color] of [
      ['black', '#000000'],
      ['white', '#ffffff'],
    ]) {
      const back = new BrowserWindow({
        ...bounds,
        frame: false,
        show: false,
        backgroundColor: color,
        roundedCorners: false,
        hasShadow: false,
      });
      await back.loadURL(page('', color, color));
      back.show();
      const wins = [];
      const w = Math.floor((workArea.width - 80) / 3);
      for (const [i, [name, opt]] of variants.entries()) {
        const win = new BrowserWindow({
          ...base,
          ...opt,
          ...(opt.backgroundColor ? { backgroundColor: bg } : {}),
          x: workArea.x + 20 + i * (w + 20),
          y: workArea.y + 60,
          width: w,
          height: 260,
        });
        await win.loadURL(page(name, bg, fg));
        win.show();
        wins.push(win);
      }
      await wait(1500);
      shot(`${theme}-on-${bn}`);
      if (theme === 'dark' && bn === 'black') {
        for (const [i, win] of wins.entries()) {
          win.focus();
          const normal = win.getBounds();
          win.maximize();
          await wait(1200);
          shot(`max-${String(i)}`);
          log(
            variants[i][0],
            'maximized',
            win.isMaximized(),
            'bounds',
            win.getBounds(),
            'normalBounds',
            win.getNormalBounds(),
            'was',
            normal,
          );
          win.unmaximize();
          await wait(800);
          log(variants[i][0], 'restored', win.getBounds());
        }
      }
      for (const win of [...wins, back]) win.destroy();
      await wait(300);
    }
  }
  fs.writeFileSync(path.join(out, 'log.txt'), lines.join('\n'));
  app.exit(0);
});
