import '../index.css';
import { RotateCcw } from 'lucide-react';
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
import { SegmentedControl } from '@/components/ui/segmented-control';
import { Switch } from '@/components/ui/switch';
import { VisitHeading } from '@/v2/components/LocationGroupHeader/VisitHeading';
import { SettingsField } from '@/v2/components/settings/common/SettingsField';
import { LAYOUT_CONSTANTS } from '@/v2/constants/layoutConstants';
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
  'accent',
  'primary',
  'ring',
  'destructive',
];
const labels = {
  ja: {
    title: 'デザインシート',
    controls: '操作と状態',
    standard: '通常',
    invalid: '入力エラー',
    disabled: '無効',
    message: 'ワールド名を入力してください。',
    participants: '参加者を表示',
    caption: 'キャプション',
    active: '表示中',
    hidden: '非表示',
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
    controls: 'Controls and states',
    standard: 'Default',
    invalid: 'Invalid',
    disabled: 'Disabled',
    message: 'Enter a world name.',
    participants: 'Show participants',
    caption: 'Caption',
    active: 'Visible',
    hidden: 'Hidden',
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
  const [disabled, setDisabled] = useState(false);
  const [participants, setParticipants] = useState(true);
  const [dark, setDark] = useState(false);
  const [name, setName] = useState(initialName);
  const invalid = !name.trim();
  const states = [
    { value: 'standard', label: copy.standard },
    { value: 'invalid', label: copy.invalid },
    { value: 'disabled', label: copy.disabled },
  ] as const;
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
    <main className="h-full overflow-auto scroll-pt-16">
      <div className="max-w-6xl mx-auto px-6 sm:px-10 pb-12 space-y-10">
        <div className="album-toolbar sticky top-0 z-20 flex items-center justify-between font-visit">
          <h1 className="text-lg font-semibold">{copy.title}</h1>
          <label className="flex items-center gap-3 text-sm">
            {copy.theme}
            <Switch checked={dark} onCheckedChange={setDark} />
          </label>
        </div>

        <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <section className="min-w-0">
            <h2 className="text-xl font-semibold">{copy.visit}</h2>

            <div
              className="mt-5 grid grid-cols-3"
              style={{ gap: LAYOUT_CONSTANTS.GAP }}
            >
              {samples.map((src) => (
                <img
                  key={src}
                  alt=""
                  className="aspect-[4/3] w-full object-cover"
                  src={src}
                />
              ))}
            </div>

            <VisitHeading
              title={name.trim() || initialName}
              date={date}
              thumbnail={samples[0]}
              onOpenWorld={() => preview(copy.world)}
              onShare={() => preview(t('common.share'))}
            >
              {participants && (
                <span className="truncate">Haru · Nao · Rin</span>
              )}
            </VisitHeading>
            <VisitHeading
              title={copy.empty}
              date={new Date(2025, 1, 22, 14, 10)}
              thumbnail={new URL('./library.webp', import.meta.url).href}
              badges={<Badge variant="secondary">Friends+</Badge>}
              onShare={() => preview(t('common.share'))}
              onOpenWorld={() => preview(copy.world)}
            >
              <span>{t('locationHeader.noPlayerInfo')}</span>
            </VisitHeading>
          </section>
          <section className="min-w-0 space-y-5">
            <h2 className="text-xl font-semibold">{copy.controls}</h2>
            <SegmentedControl
              label={copy.controls}
              options={states}
              value={disabled ? 'disabled' : invalid ? 'invalid' : 'standard'}
              onValueChange={(state) => {
                setDisabled(state === 'disabled');
                if (state === 'invalid') setName('');
                else if (invalid) setName(initialName);
              }}
            />
            <SettingsField
              htmlFor="sample-name"
              label={copy.name}
              error={invalid ? copy.message : undefined}
            >
              <div className="flex items-center gap-2">
                <Input
                  id="sample-name"
                  value={name}
                  placeholder={initialName}
                  disabled={disabled}
                  aria-invalid={invalid}
                  aria-describedby={invalid ? 'sample-name-error' : undefined}
                  onChange={(e) => setName(e.target.value)}
                />
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={copy.reset}
                  title={copy.reset}
                  disabled={disabled || name === initialName}
                  onClick={() => setName(initialName)}
                >
                  <RotateCcw aria-hidden size={16} />
                </Button>
              </div>
            </SettingsField>
            <label className="flex items-center justify-between gap-2 text-sm">
              {copy.participants}
              <Switch
                checked={participants}
                onCheckedChange={setParticipants}
                disabled={disabled}
              />
            </label>
            <div className="flex gap-2">
              <Button
                disabled={disabled || invalid}
                onClick={() => preview(t('common.share'))}
              >
                {t('common.share')}
              </Button>
              <Button
                variant="secondary"
                disabled={disabled || invalid}
                onClick={() => preview(copy.world)}
              >
                {copy.world}
              </Button>
            </div>
          </section>
        </div>
        <section className="space-y-5">
          <h2 className="text-xl font-semibold">{copy.tokens}</h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-4">
            {tokens.map((token) => (
              <div key={token} className="space-y-2">
                <div
                  className="h-12 rounded-control shadow-lift"
                  style={{ backgroundColor: `hsl(var(--${token}))` }}
                />
                <code className="block text-xs text-muted-foreground">
                  {token}
                </code>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-6">
            <span className="text-base font-medium">16　{copy.name}</span>
            <span className="text-sm">14　{copy.caption}</span>
            <Badge variant={participants ? 'success' : 'secondary'}>
              {participants ? copy.active : copy.hidden}
            </Badge>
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
            closeLabel={t('common.close')}
            className="w-[min(24rem,100svw-2rem)] gap-4"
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
