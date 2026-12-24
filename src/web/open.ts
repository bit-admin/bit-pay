import { mount } from 'svelte';
import Root from './pages/OpenShare.svelte';
import './styles.css';

mount(Root, { target: document.getElementById('app')! });
