import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import type { Plugin } from 'vite';

/** 빌드 결과물 목록으로 서비스 워커(sw.js)를 생성하는 작은 플러그인 */
function serviceWorker(): Plugin {
  return {
    name: 'wallhero-sw',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const files = new Set(['./', 'index.html', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png']);
      for (const name of Object.keys(bundle)) if (!name.endsWith('.map')) files.add(name);
      const template = readFileSync(fileURLToPath(new URL('./sw-template.js', import.meta.url)), 'utf8');
      const source = template
        .replaceAll('__VERSION__', Date.now().toString(36))
        .replaceAll('__ASSETS__', JSON.stringify([...files]));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

export default defineConfig({
  // 상대 경로로 빌드해서 GitHub Pages(/wallHero/) 등 어떤 하위 경로에서도 동작하게 함
  base: './',
  plugins: [serviceWorker()],
});
