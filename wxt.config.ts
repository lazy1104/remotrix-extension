import { defineConfig } from 'wxt';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  srcDir: '.',
  outDir: '.output',
  alias: {
    '@/lib': fileURLToPath(new URL('./src/lib', import.meta.url)),
  },
  manifest: ({ browser }) => ({
    name: 'Remotrix 浏览器接管',
    short_name: 'Remotrix',
    description: '把链接、下载一键发送到本地 Remotrix 下载管理器',
    permissions:
      browser === 'firefox'
        ? ['contextMenus', 'storage', 'downloads', 'webRequest', 'webRequestBlocking']
        : ['contextMenus', 'storage', 'downloads', 'webRequest', 'downloads.ui'],
    host_permissions: [
      ...(browser === 'firefox' ? [] : ['http://127.0.0.1:*/', 'http://localhost:*/']),
      'http://*/*',
      'https://*/*',
    ],
    icons: {
      16: 'icon/icon-16.png',
      32: 'icon/icon-32.png',
      48: 'icon/icon-48.png',
      128: 'icon/icon-128.png',
    },
    action: {
      default_title: 'Remotrix 浏览器接管',
      default_popup: 'popup/index.html',
      default_icon: {
        16: 'icon/icon-16.png',
        32: 'icon/icon-32.png',
        48: 'icon/icon-48.png',
      },
    },
    options_ui: {
      page: 'options/index.html',
      open_in_tab: true,
    },
    minimum_chrome_version: '109',
    ...(browser === 'firefox' && {
      browser_specific_settings: {
        gecko: {
          id: 'remotrix-extension@remotrix.local',
          strict_min_version: '109.0',
          data_collection_permissions: { required: ['none'] },
        },
      },
    }),
  }),
});