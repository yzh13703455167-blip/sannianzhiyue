import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { APP_SHORT_TITLE, APP_TITLE, IS_TEST } from './config/variant';
import './styles/global.css';

// 测试版的 manifest 由 Vite 在 HTML 中选定；此处同步标题和主题。
if (IS_TEST) {
  document.title = APP_TITLE;
  document
    .querySelector('meta[name="apple-mobile-web-app-title"]')
    ?.setAttribute('content', APP_SHORT_TITLE);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', '#1a1020');
} else {
  document.title = APP_TITLE;
}

const container = document.getElementById('root');
if (!container) throw new Error('未找到 #root 挂载点');

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
