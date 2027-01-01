import { defineConfig } from 'vite';

import scene from './src/scene.json' with { type: 'json' };

const { narrow, wide } = scene;

export default defineConfig({
  // GitHub Pages では /vrchat-albums/ の下に置かれる
  base: './',
  plugins: [
    {
      // 撮り直しで窓の高さが変わっても、画面写真を入れる枠の縦横比がずれないようにする
      name: 'scene-ratio',
      transformIndexHtml: () => [
        {
          tag: 'style',
          children: `:root { --wide: ${wide.width} / ${wide.height}; --narrow: ${narrow.width} / ${narrow.height}; }`,
        },
      ],
    },
    {
      // 動く配置に組む前の、文が縦に並んだ状態を見せない。読み込めなければ、その状態で表示される
      name: 'render-blocking-script',
      transformIndexHtml: {
        order: 'post',
        handler: (html) =>
          html.replace(
            '<script type="module"',
            '<script type="module" blocking="render"',
          ),
      },
    },
  ],
});
