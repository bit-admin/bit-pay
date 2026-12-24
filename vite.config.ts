import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vite';

// 只构建页面；Worker 由 Wrangler 打包
export default defineConfig({ plugins: [svelte()] });
