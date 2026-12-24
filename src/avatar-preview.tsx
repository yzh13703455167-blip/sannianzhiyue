import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { AvatarPreview } from './components/AvatarPreview';
import './styles/global.css';
import './styles/avatar-preview.css';

const container = document.getElementById('avatar-preview-root');
if (!container) throw new Error('未找到人物预览挂载点');

createRoot(container).render(
  <StrictMode>
    <AvatarPreview />
  </StrictMode>,
);
