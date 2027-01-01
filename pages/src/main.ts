import './scene';

const RELEASE_API =
  'https://api.github.com/repos/tktcorporation/vrchat-albums/releases/latest';

interface Release {
  tag_name: string;
  assets: { name: string; size: number; browser_download_url: string }[];
}

/** アプリを入れられない、スマホや VR ゴーグルなどで見ているか。 */
const isMobile = () => {
  const agent = navigator.userAgent;
  // iPad は Mac、「PC 版サイト」を開いた Android は Linux と名乗る
  const isTouchOnly =
    navigator.maxTouchPoints > 1 && !matchMedia('(any-pointer: fine)').matches;
  const isIpad = agent.includes('Mac') && navigator.maxTouchPoints > 1;
  return (
    /Android|iPhone|iPad|Mobile|Quest|OculusBrowser|CrOS/.test(agent) ||
    isIpad ||
    (agent.includes('Linux') && isTouchOnly)
  );
};

const downloads = document.querySelectorAll('[data-download]');
const notes = document.querySelectorAll('[data-download-note]');
const detail = document.querySelector('[data-download-detail]')!;
const toast = document.querySelector('[data-toast]')!;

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

const applyRelease = ({ tag_name: version, assets }: Release) => {
  const installer = assets.find(({ name }) => name.endsWith('.exe'));
  if (!installer) {
    return;
  }
  for (const download of downloads) {
    download.setAttribute('href', installer.browser_download_url);
  }
  detail.textContent = `Windows 10 / 11 ・ ${version} ・ ${Math.round(installer.size / 1e6)} MB`;
};

if (isMobile()) {
  for (const download of downloads) {
    const send = document.createElement('button');
    send.type = 'button';
    send.className = download.className;
    send.textContent = 'パソコンに送る';
    send.addEventListener('click', sendToComputer);
    download.replaceWith(send);
  }
  for (const note of notes) {
    note.textContent = 'Windowsで使う無料のアプリです';
  }
} else {
  // 取れないときは、HTML に書いたリリースのページへのリンクのまま使える
  fetch(RELEASE_API)
    .then((response) =>
      response.ok
        ? (response.json() as Promise<Release>)
        : Promise.reject(new Error(String(response.status))),
    )
    .then(applyRelease)
    .catch(() => {});
}
