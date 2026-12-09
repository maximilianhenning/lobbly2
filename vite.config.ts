import { defineConfig, type Plugin } from 'vite';
import fs from 'node:fs';
import path from 'node:path';

function classicScriptTag(): Plugin {
  return {
    name: 'classic-script-tag',
    closeBundle() {
      const file = path.resolve('dist/index.html');
      if (!fs.existsSync(file)) return;
      const html = fs.readFileSync(file, 'utf8');
      fs.writeFileSync(file, html.replace(/<script type="module"[^>]*src="([^"]+)"[^>]*><\/script>/, '<script defer src="$1"></script>'));
    },
  };
}

export default defineConfig({
  base: './',
  build: {
    target: 'es2020',
    rollupOptions: {
      output: {
        format: 'iife',
        entryFileNames: 'assets/lobbly.js',
        assetFileNames: 'assets/[name][extname]',
      },
    },
  },
  plugins: [classicScriptTag()],
});
