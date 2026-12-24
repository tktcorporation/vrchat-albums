const { app, BrowserWindow, nativeTheme, screen } = require('electron');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const out = path.resolve(process.argv.at(-1));
fs.mkdirSync(out, { recursive: true });
const wait = (ms) =>
  new Promise((r) => {
    setTimeout(r, ms);
  });
const lines = [];
const log = (...a) => {
  lines.push(
    a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '),
  );
  console.log(lines.at(-1));
  fs.writeFileSync(path.join(out, 'log.txt'), lines.join('\n'));
};
const ps = (c) =>
  execFileSync('powershell', ['-NoProfile', '-Command', c], {
    encoding: 'utf8',
  });
const shot = (name) => {
  const f = path.join(out, `${name}.png`);
  if (process.platform === 'darwin') execFileSync('screencapture', ['-x', f]);
  else
    ps(
      `Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $i=New-Object System.Drawing.Bitmap $b.Width,$b.Height; $g=[System.Drawing.Graphics]::FromImage($i); $g.CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size); $i.Save('${f}')`,
    );
};
const url = (html) =>
  `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
const PHOTO =
  'background:radial-gradient(circle at 20% 20%,#ff5f6d,transparent 40%),radial-gradient(circle at 80% 30%,#24c6dc,transparent 45%),radial-gradient(circle at 50% 90%,#ffc371,transparent 45%),#514a9d';
const isWin = process.platform === 'win32';
const material = (m) => (isWin ? { backgroundMaterial: m } : { vibrancy: m });
const variants = isWin
  ? ['opaque', 'mica', 'acrylic', 'tabbed']
  : ['opaque', 'sidebar', 'under-window', 'hud'];
const page = (name, dark, tint) =>
  url(
    `<style>body{margin:0;height:100vh;overflow:hidden;background:rgb(${dark ? '20 20 21' : '255 255 255'} / ${tint});color:${dark ? '#eee' : '#111'};font:14px sans-serif}
    i{display:block;width:44%;height:70px;margin:8px;float:left;background:#${dark ? '446' : 'aac'}}</style>
    <div style="padding:12px">${name} ${tint}</div><div id=s style="height:300px;overflow:auto">${'<i></i>'.repeat(400)}</div>
    <script>let y=0;window.go=()=>{const e=performance.now()+5000;const f=()=>{y+=6;s.scrollTop=y%8000;if(performance.now()<e)requestAnimationFrame(f)};f()}</script>`,
  );
/** プロセスごとの CPU 秒 */
const cpu = () => {
  if (!isWin) {
    return execFileSync('ps', ['-Ao', 'time,comm'], { encoding: 'utf8' })
      .split('\n')
      .filter((l) => /WindowServer/.test(l))
      .join(';');
  }
  return ps('(Get-Process dwm | Measure-Object CPU -Sum).Sum').trim();
};
app.on('window-all-closed', () => {});
void app.whenReady().then(async () => {
  log(process.platform, process.getSystemVersion(), app.getGPUFeatureStatus());
  if (isWin)
    log(
      ps(
        "(Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion').ProductName; (Get-CimInstance Win32_VideoController).Name",
      ),
    );
  log('reduced', nativeTheme.prefersReducedTransparency);
  const { bounds, workArea } = screen.getPrimaryDisplay();
  log(bounds, workArea);
  for (const theme of ['dark', 'light']) {
    nativeTheme.themeSource = theme;
    const dark = theme === 'dark';
    for (const [bn, css] of [
      ['photo', PHOTO],
      ['black', 'background:#000'],
    ]) {
      const back = new BrowserWindow({
        ...bounds,
        frame: false,
        show: false,
        roundedCorners: false,
        hasShadow: false,
      });
      await back.loadURL(url(`<body style="margin:0;height:100vh;${css}">`));
      back.show();
      const w = Math.floor((workArea.width - 100) / 4);
      const wins = [];
      for (const [i, v] of variants.entries()) {
        const glass = v !== 'opaque';
        const win = new BrowserWindow({
          frame: false,
          titleBarStyle: 'hidden',
          show: false,
          ...(glass
            ? { ...material(v), visualEffectState: 'active' }
            : { backgroundColor: dark ? '#141415' : '#ffffff' }),
          x: workArea.x + 20 + i * (w + 20),
          y: workArea.y + 60,
          width: w,
          height: 360,
        });
        await win.loadURL(page(v, dark, glass ? 0.5 : 1));
        if (isWin && dark) win.setAccentColor('#5a5a62');
        win.show();
        wins.push(win);
      }
      for (const [i, win] of wins.entries()) {
        win.focus();
        await wait(1200);
        shot(`${theme}-${bn}-focus-${variants[i]}`);
      }
      if (theme === 'dark' && bn === 'photo') {
        for (const [i, win] of wins.entries()) {
          win.focus();
          await wait(500);
          const a = cpu();
          app.getAppMetrics();
          await win.webContents.executeJavaScript('go()');
          await wait(5200);
          log(
            'cpu',
            variants[i],
            'os',
            a,
            cpu(),
            'app%',
            app.getAppMetrics().map((m) => [m.type, m.cpu.percentCPUUsage]),
          );
        }
        for (const i of [0, 2]) {
          const win = wins[i];
          win.focus();
          win.maximize();
          await wait(1200);
          shot(`max-${variants[i]}`);
          log(variants[i], 'max', win.isMaximized(), win.getBounds());
          win.unmaximize();
          await wait(1000);
          shot(`restored-${variants[i]}`);
          log(variants[i], 'restored', win.getBounds());
        }
      }
      for (const win of [...wins, back]) win.destroy();
      await wait(300);
    }
  }
  app.exit(0);
});
