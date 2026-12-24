import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vite';

// 只构建页面；Worker 由 Wrangler 打包。s、m 是独立页面，不载入主应用，也不读取保存的凭证
export default defineConfig({
  plugins: [svelte()],
  build: { rolldownOptions: { input: ['index.html', 's.html', 'm.html'] } },
});
