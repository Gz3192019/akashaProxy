import { createApp } from 'vue';
import 'miuix-vue/style.css';
import './style.css';
import App from './App.vue';
import { initStore } from './lib/store';

initStore();
createApp(App).mount('#app');
