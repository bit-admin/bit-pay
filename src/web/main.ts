import { mount } from 'svelte';
import Root from './App.svelte';
import './lib/install.svelte.ts'; // 尽早监听浏览器的安装事件
import './styles.css';

mount(Root, { target: document.getElementById('app')! });
