const RELEASE_API =
  'https://api.github.com/repos/tktcorporation/vrchat-albums/releases/latest';

const PLATFORMS = {
  windows: {
    label: 'Windows版をダウンロード',
    extension: '.exe',
    target: 'Windows 10・11',
  },
  // ブラウザからは Intel の Mac と見分けられないので、対応を書いて知らせる
  mac: {
    label: 'Mac版をダウンロード',
    extension: '.dmg',
    target: 'Appleシリコン',
  },
  linux: {
    label: 'Linux版をダウンロード',
    extension: '.AppImage',
    target: 'AppImage',
  },
} as const;

type Platform = keyof typeof PLATFORMS;

interface Release {
  tag_name: string;
  assets: { name: string; size: number; browser_download_url: string }[];
}

/** 見ている端末。スマホや VR ゴーグルなど、アプリを入れられない端末は null。 */
const detectPlatform = (): Platform | null => {
  const agent = navigator.userAgent;
  // iPad は Mac、「PC 版サイト」を開いた Android は Linux と名乗る
  const isTouchOnly =
    navigator.maxTouchPoints > 1 && !matchMedia('(any-pointer: fine)').matches;
  const isIpad = agent.includes('Mac') && navigator.maxTouchPoints > 1;
  if (
    /Android|iPhone|iPad|Mobile|Quest|OculusBrowser|CrOS/.test(agent) ||
    isIpad ||
    (agent.includes('Linux') && isTouchOnly)
  ) {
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

let hideToast: ReturnType<typeof setTimeout>;
const showToast = (message: string) => {
  clearTimeout(hideToast);
  toast.textContent = message;
  hideToast = setTimeout(() => {
    toast.textContent = '';
  }, 4000);
};

/** パソコンで開けるよう、このページのアドレスを送る。 */
const sendToComputer = () => {
  const url = 'https://tktcorporation.github.io/vrchat-albums/';
  if ('share' in navigator) {
    // 送り先を選ばずに閉じたときも失敗として返るが、何もしなくてよい
    navigator.share({ title: 'VRChat Albums', url }).catch(() => {});
    return;
  }
  (navigator as Navigator).clipboard.writeText(url).then(
    () => showToast('ページのURLをコピーしました'),
    // 自分で写せるよう、アドレスを消さずに見せておく
    () => {
      toast.textContent = url;
    },
  );
};

const platform = detectPlatform();
if (platform) {
  primary.textContent = PLATFORMS[platform].label;
  note.textContent = `無料 ・ ${PLATFORMS[platform].target}`;
} else {
  const send = document.createElement('button');
  send.type = 'button';
  send.className = primary.className;
  send.textContent = 'このページをパソコンに送る';
  send.addEventListener('click', sendToComputer);
  primary.replaceWith(send);
  note.textContent = 'Windows、Mac、Linuxで使える無料のアプリです';
}

const applyRelease = ({ tag_name: version, assets }: Release) => {
  for (const [name, { extension, target }] of Object.entries(PLATFORMS)) {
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
      note.textContent = `無料 ・ ${target} ・ ${version} ・ ${Math.round(asset.size / 1e6)} MB`;
    }
  }
};

// 取れないときは、HTML に書いたリリースのページへのリンクのまま使える。
// 入れられない端末では、数百 MB のファイルをじかに落とさせない。
if (platform) {
  fetch(RELEASE_API)
    .then((response) =>
      response.ok
        ? (response.json() as Promise<Release>)
        : Promise.reject(new Error(String(response.status))),
    )
    .then(applyRelease)
    .catch(() => {});
}
