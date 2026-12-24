import { mount } from 'svelte';
import Root from './pages/ManageShare.svelte';
import './styles.css';

mount(Root, { target: document.getElementById('app')! });
