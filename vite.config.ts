import { defineConfig } from 'vite';

export default defineConfig({
  // 상대 경로로 빌드해서 GitHub Pages(/wallHero/) 등 어떤 하위 경로에서도 동작하게 함
  base: './',
});
