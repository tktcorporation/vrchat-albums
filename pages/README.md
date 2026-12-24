# ランディングページ

https://tktcorporation.github.io/vrchat-albums/ の中身。main に入ると自動で公開される。

```bash
pnpm dev:landing     # 手元で開く
pnpm capture:landing # 画面写真を今のアプリから撮り直す
```

## 画面写真

`public/screenshots/` は、見本のアルバムを開いた実際のアプリの画面。アプリの見た目が変わったら `pnpm capture:landing` で撮り直してコミットする。撮る場面は [landing.spec.ts](../playwright/landing.spec.ts) が決める。

画面の無い Linux では `xvfb-run -a -s "-screen 0 2880x1800x24" pnpm capture:landing` で撮る。字形をそろえるため、Inter と Noto Sans CJK JP を入れておく（Ubuntu では `fonts-inter` と `fonts-noto-cjk`）。

見本のワールド・人の名前・写真はすべて架空で、写真は [art/worlds.py](../playwright/landing/art/worlds.py) で描いた 3D の画像。実在のワールドや利用者の写真は使わない。
