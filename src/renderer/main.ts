/**
 * @file 掛載 Vue 根元件與共用樣式，作為桌面介面的前端入口。
 */
import { createApp } from 'vue';
import App from './App.vue';
import './style.css';
createApp(App).mount('#app');
