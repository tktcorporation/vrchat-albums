import { defineConfig } from 'vite';

export default defineConfig({
  // GitHub Pages では /vrchat-albums/ の下に置かれる
  base: './',
  plugins: [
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
