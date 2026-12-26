import React from 'react';
import { createRoot } from 'react-dom/client';

/// <reference types="@welldone-software/why-did-you-render" />
import './components/lib/wdyr';

import './index.css';
import App from './v2/App';
import { refuseFileDrops } from './v2/lib/refuseFileDrops';
import { ViewerApp } from './v2/viewer/ViewerApp';

const container = document.querySelector('#root');
if (!container) {
  throw new Error('Root element not found');
}
refuseFileDrops();
// 写真のウィンドウは同じ画面を `#viewer` 付きで読み込む（electron/viewerWindow.ts）。
const isViewer = window.location.hash === '#viewer';
const root = createRoot(container);
root.render(
  <React.StrictMode>{isViewer ? <ViewerApp /> : <App />}</React.StrictMode>,
);
