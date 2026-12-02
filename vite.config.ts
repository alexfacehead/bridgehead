import { defineConfig } from 'vite';

// base './' keeps every asset path relative, so the built game runs from the
// root of a site, a sub-folder (GitHub Pages, itch.io) or a home-screen install.
export default defineConfig({
  base: './',
  server: { open: true },
});
