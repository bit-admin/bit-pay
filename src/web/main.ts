import { mount } from 'svelte';
import Root from './App.svelte';
import './styles.css';

mount(Root, { target: document.getElementById('app')! });
