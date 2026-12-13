import '../index.css';
import { Images, Users } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { VisitHeading } from '@/v2/components/LocationGroupHeader/VisitHeading';
import { PhotoFilter } from '@/v2/components/PhotoFilter';
import { useI18n } from '@/v2/i18n/store';
import { setRootTheme } from '@/v2/utils/theme';

const samples = ['./visit-0.webp', './visit-1.webp', './visit-2.webp'].map(
  (path) => new URL(path, import.meta.url).href,
);
const tokens = [
  'background',
  'foreground',
  'muted',
  'muted-foreground',
  'border',
  'primary',
  'ring',
  'destructive',
];
const labels = {
  ja: {
    title: 'デザインシート',
    theme: 'ダークモード',
    visit: '訪問ごとの写真',
    name: 'ワールド名',
    reset: '元に戻す',
    tokens: '色と文字',
    note: '操作見本です。外部サイトへの移動や共有は行いません。',
    world: 'ワールドを開く',
    empty: '海辺の図書館',
    pending: '読み込み中',
  },
  en: {
    title: 'Design sheet',
    theme: 'Dark mode',
    visit: 'Photos by visit',
    name: 'World name',
    reset: 'Reset',
    tokens: 'Color and type',
    note: 'This preview does not open links or share anything.',
    world: 'Open world',
    empty: 'Seaside Library',
    pending: 'Loading',
  },
};
const initialName = '夕暮れの駅 / Sunset Station';
const date = new Date(2025, 1, 22, 17, 36);

/** 開発用の見本。アプリの通信処理を呼ばずに表示部品と状態を確認する。 */
function Sheet() {
  const { language, t } = useI18n();
  const copy = labels[language];
  const [dark, setDark] = useState(false);
  const [filtered, setFiltered] = useState(false);
  const [name, setName] = useState(initialName);
  const opener = useRef<HTMLElement | null>(null);
  const [dialog, setDialog] = useState('');
  const preview = (title: string) => {
    opener.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    setDialog(title);
  };
  useEffect(() => setRootTheme(dark), [dark]);
  return (
    <main className="h-full overflow-auto">
      <div className="max-w-5xl mx-auto px-8 py-8 space-y-8">
        <div className="flex items-center justify-between">
          <span className="inline-flex gap-2 items-center text-sm font-semibold">
            <Images className="size-5 text-primary" />
            VRChat Albums
          </span>
          <label className="flex items-center gap-3 text-sm">
            {copy.theme}
            <Switch checked={dark} onCheckedChange={setDark} />
          </label>
        </div>
        <h1 className="text-3xl font-semibold">{copy.title}</h1>
        <section>
          <div className="flex items-center justify-between border-b pb-3">
            <h2 className="text-sm font-semibold">{copy.visit}</h2>
            <PhotoFilter active={filtered} onChange={setFiltered} />
          </div>
          <VisitHeading
            title={name.trim() || initialName}
            date={date}
            photoCount={samples.length}
            onOpenWorld={() => preview(copy.world)}
            onShare={() => preview(t('common.share'))}
          >
            <span className="inline-flex items-center gap-2">
              <Users className="size-3.5" />
              3　Haru / Nao / Rin
            </span>
          </VisitHeading>
          <div className="grid grid-cols-3 gap-1">
            {samples.map((src) => (
              <img
                key={src}
                alt=""
                className="aspect-video w-full object-cover"
                src={src}
              />
            ))}
          </div>
          {!filtered && (
            <VisitHeading
              title={copy.empty}
              date={new Date(2025, 1, 22, 14, 10)}
              photoCount={0}
              badges={<Badge variant="secondary">Friends+</Badge>}
              onShare={() => preview(t('common.share'))}
              onOpenWorld={() => preview(copy.world)}
            >
              <span>{t('locationHeader.noPlayerInfo')}</span>
            </VisitHeading>
          )}
        </section>
        <section className="flex items-center gap-3 flex-wrap">
          <label className="flex gap-4 items-center flex-1 text-sm whitespace-nowrap">
            {copy.name}
            <Input value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <Button
            variant="outline"
            disabled={name === initialName}
            onClick={() => setName(initialName)}
          >
            {copy.reset}
          </Button>
          <Button onClick={() => preview(t('common.share'))}>
            {t('common.share')}
          </Button>
        </section>
        <section className="border-t pt-6 space-y-4">
          <h2 className="font-semibold">{copy.tokens}</h2>
          <div className="grid grid-cols-4 lg:grid-cols-8 gap-3">
            {tokens.map((token) => (
              <div key={token}>
                <div
                  className="h-12 rounded-md border"
                  style={{ backgroundColor: `hsl(var(--${token}))` }}
                />
                <code className="text-xs">{token}</code>
              </div>
            ))}
          </div>
          <div className="flex items-baseline gap-6">
            <span className="text-base font-semibold">16　{copy.name}</span>
            <span className="text-sm">14　{copy.visit}</span>
            <span className="text-xs tabular-nums text-muted-foreground">
              12　2025.02.22
            </span>
            <Badge variant="secondary">{copy.pending}</Badge>
          </div>
        </section>
        <Dialog
          open={!!dialog}
          onOpenChange={(open) => {
            if (!open) setDialog('');
          }}
        >
          <DialogContent
            className="w-96 gap-4"
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              opener.current?.focus();
            }}
          >
            <DialogTitle>{dialog}</DialogTitle>
            <DialogDescription>{copy.note}</DialogDescription>
            <Button variant="secondary" onClick={() => setDialog('')}>
              {t('common.close')}
            </Button>
          </DialogContent>
        </Dialog>
      </div>
    </main>
  );
}
const root = document.getElementById('root');
if (root) createRoot(root).render(<Sheet />);
