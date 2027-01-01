import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { taskReviewPreviewBuild } from './src/taskReviewMode.ts';

export default defineConfig({
  plugins: [react(), {
    name: 'play-your-life-offline-shell',
    apply: 'build',
    generateBundle(_output, bundle) {
      if (process.env.VITE_ANDROID_APP === 'true') return;
      // Pre-cache the entry shell and its static imports. Dynamic chunks (3D rooms,
      // reports, focus and secondary sections) are fetched on demand and cached then.
      // Recursing through chunk.imports keeps offline reloads working for Firebase/React
      // while avoiding a full download of every lazy section during installation.
      const entryFiles = new Set<string>();
      const visit = (file: string): void => {
        if (entryFiles.has(file)) return;
        entryFiles.add(file);
        const item = bundle[file];
        if (item?.type === 'chunk') item.imports.forEach(visit);
      };
      Object.entries(bundle).forEach(([file, item]) => {
        if (item.type === 'chunk' && item.isEntry) visit(file);
      });
      const assets = Object.entries(bundle).filter(([file, item]) =>
        // Keep all route chunks offline except the heaviest optional 3D scenes.
        // This preserves offline navigation to notes, tasks, focus and reports
        // while avoiding a first-install download of the 3D engine.
        (item.type === 'chunk' && !/(?:vendor-3d|RoomScene3D|LifeCity|SportRoomDemo|RoomEngine)/.test(file)) ||
        /\.css$/.test(file) ||
        /(?:^|\/)stage-trophy-[\w-]+\.svg$/.test(file) ||
        /(?:^|\/)manrope-cyrillic-ext-wght-normal-[\w-]+\.woff2$/.test(file),
      ).map(([file]) => file).sort();
      const version = createHash('sha256').update(assets.join('\n')).update(readFileSync(new URL('./index.html', import.meta.url))).digest('hex').slice(0, 12);
      const source = readFileSync(new URL('./public/sw.js', import.meta.url), 'utf8')
        .replace('/* @shell-version */ null', JSON.stringify(version))
        .replace('/* @shell-files */ []', JSON.stringify(['index.html', ...assets]));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  }],
  define: { 'import.meta.env.TASK_REVIEW_PREVIEW': JSON.stringify(taskReviewPreviewBuild(process.env.VERCEL_ENV, process.env.VERCEL_GIT_COMMIT_REF)) },
  base: process.env.VITE_BASE_PATH || '/',
  optimizeDeps: { include: ['nspell'] },
  build: {
    // Pack the additional project UI without raising the web/Android download budgets.
    minify: 'terser',
    terserOptions: { maxWorkers: 2, compress: { passes: 3 } },
    cssMinify: 'lightningcss',
    // Keep the shaded Android navigation SVGs as cacheable files instead of
    // inlining all twenty icons into the JavaScript entry bundle.
    // The existing Manrope Cyrillic Extended subset belongs in the cached
    // font asset, not as base64 in every download of the main stylesheet.
    assetsInlineLimit: (filePath) =>
      filePath.includes('/src/assets/android-nav/') || filePath.endsWith('/stage-trophy.svg') ||
      filePath.endsWith('/manrope-cyrillic-ext-wght-normal.woff2') ? false : undefined,
    // Библиотеки — в отдельных файлах: они меняются редко и остаются в кеше браузера после обновлений игры,
    // а скачиваются параллельно с кодом приложения.
    rollupOptions: {
      output: {
        onlyExplicitManualChunks: true,
        manualChunks(id) {
          // Общая отложенная загрузка таймера и отчётов без дублирования обвязки.
          if (/\/src\/(focusSessions|components\/(Focus(Page|History|Section|Bar|Month|Stats)|useFocusSignals))\.(tsx?|css)$/.test(id)) return 'focus';
          if (!id.includes('node_modules')) return undefined;
          if (/node_modules\/(@firebase|firebase|idb|re2js)\//.test(id)) return 'vendor-firebase';
          if (/node_modules\/(react|react-dom|scheduler)\//.test(id)) return 'vendor-react';
          if (/node_modules\/(three|@react-three|zustand|camera-controls|maath)\//.test(id)) return 'vendor-3d';
          if (/node_modules\/(nspell|typo-js)\//.test(id)) return 'vendor-spellcheck';
          return undefined;
        },
      },
    },
  },
});
