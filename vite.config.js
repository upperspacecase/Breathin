import { defineConfig } from 'vite';

export default defineConfig({
  root: 'src',
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: 'src/index.html',
        app: 'src/app.html',
      },
    },
  },
  server: {
    port: 3000,
    https: false,
  },
});
