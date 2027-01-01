# ランディングページ

https://tktcorporation.github.io/vrchat-albums/ の中身。main に入ると自動で公開される。

```bash
pnpm dev:landing     # 手元で開く
pnpm capture:landing # 画面写真を今のアプリから撮り直す
```

## 画面写真

`public/screenshots/` は、見本のアルバムを開いた実際のアプリの画面。アプリの見た目が変わったら `pnpm capture:landing` で撮り直してコミットする。撮る場面は [landing.spec.ts](../playwright/landing.spec.ts) が決める。広い窓（`wide/`）とスマホ用の狭い窓（`narrow/`）で同じ場面を撮り、写真 1 枚ずつの絵（`prints/`）と、窓の中での位置（`src/scene.json`）も同じコマンドが書き出す。ページはこれを重ねて動かすので、まとめて撮り直す。

画面の無い Linux では `xvfb-run -a -s "-screen 0 2880x1920x24" pnpm capture:landing` で撮る。字形をそろえるため、Inter と Noto Sans CJK JP を入れておく（Ubuntu では `fonts-inter` と `fonts-noto-cjk`）。

写真は作者が VRChat で撮ったもので、ワールドの名前も実在する。訪れた日時と一緒にいた人の名前は架空。差し替えるときは次のようにする。

1. 公開してよい写真を選ぶ。ほかの人の名札やチャット、版権物が写ったものは使わない
2. 元の PNG をリポジトリの外に置き、`pnpm import:landing-photos <元の写真のフォルダ> <書き出し先>` で作り直す。元の PNG には撮影者とワールドの ID が入っているので、コミットしない
3. `playwright/landing/photos/` に置き、[album.ts](../playwright/landing/album.ts) のワールドと訪問を直す。共有用の絵に使う 4 枚（`landing.spec.ts` の `makeShareImage`）と、`index.html` の画面写真の `alt` も合わせる
4. `pnpm capture:landing` で撮り直す
