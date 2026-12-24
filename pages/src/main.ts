const RELEASE_API =
  'https://api.github.com/repos/tktcorporation/vrchat-albums/releases/latest';

const PLATFORMS = {
  windows: { label: 'Windows版をダウンロード', extension: '.exe' },
  mac: { label: 'Mac版をダウンロード', extension: '.dmg' },
  linux: { label: 'Linux版をダウンロード', extension: '.AppImage' },
} as const;

type Platform = keyof typeof PLATFORMS;

interface Release {
  tag_name: string;
  assets: { name: string; size: number; browser_download_url: string }[];
}

/** 見ている端末。アプリを入れられないスマホとタブレットは null。 */
const detectPlatform = (): Platform | null => {
  const agent = navigator.userAgent;
  // iPad は Mac と名乗るので、指で触れるかどうかで見分ける
  const isTouchMac = agent.includes('Mac') && navigator.maxTouchPoints > 1;
  if (/Android|iPhone|iPad|Mobile/.test(agent) || isTouchMac) {
    return null;
  }
  if (agent.includes('Mac')) {
    return 'mac';
  }
  return agent.includes('Linux') ? 'linux' : 'windows';
};

const query = (selector: string): HTMLElement => {
  const element = document.querySelector<HTMLElement>(selector);
  if (!element) {
    throw new Error(`${selector} が見つかりません`);
  }
  return element;
};

const primary = query('[data-primary-download]');
const note = query('[data-primary-note]');
const toast = query('[data-toast]');

/** スマホでは、パソコンで開くためにこのページのアドレスを送れるようにする。 */
const sendToComputer = async () => {
  const url = 'https://tktcorporation.github.io/vrchat-albums/';
  if ('share' in navigator) {
    // 送り先を選ばずに閉じたときも失敗として返るが、何もしなくてよい
    await navigator.share({ title: 'VRChat Albums', url }).catch(() => {});
    return;
  }
  await (navigator as Navigator).clipboard.writeText(url);
  toast.textContent = 'アドレスをコピーしました';
  setTimeout(() => {
    toast.textContent = '';
  }, 3000);
};

const platform = detectPlatform();
if (platform) {
  primary.textContent = PLATFORMS[platform].label;
} else {
  primary.textContent = 'パソコンに送る';
  primary.setAttribute('role', 'button');
  note.textContent = 'Windows・Mac・Linux用の無料アプリです';
  primary.addEventListener('click', (event) => {
    event.preventDefault();
    void sendToComputer();
  });
}

const applyRelease = ({ tag_name: version, assets }: Release) => {
  for (const [name, { extension }] of Object.entries(PLATFORMS)) {
    const asset = assets.find((candidate) =>
      candidate.name.endsWith(extension),
    );
    if (!asset) {
      continue;
    }
    query(`[data-platform="${name}"]`).setAttribute(
      'href',
      asset.browser_download_url,
    );
    if (name === platform) {
      primary.setAttribute('href', asset.browser_download_url);
      note.textContent = `無料 ・ ${version} ・ ${Math.round(asset.size / 1e6)} MB`;
    }
  }
};

// 取れないときは、HTML に書いたリリースのページへのリンクのまま使える
void fetch(RELEASE_API)
  .then((response) =>
    response.ok
      ? (response.json() as Promise<Release>)
      : Promise.reject(new Error(String(response.status))),
  )
  .then(applyRelease)
  .catch(() => {});
