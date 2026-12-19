import { defineConfig } from 'vite'

// Relative asset paths so the zipped dist/ runs from any Bloxity host path.
// `npm run build:artifact` (vite build --mode artifact) makes a claude.ai artifact build in
// dist-artifact/: unminified, with three.js loaded from the jsDelivr CDN through an import map
// instead of being bundled.
const THREE_CDN = 'https://cdn.jsdelivr.net/npm/three@0.171.0'

export default defineConfig(({ mode }) => {
  const artifact = mode === 'artifact'
  return {
    base: './',
    plugins: artifact
      ? [
          {
            name: 'three-importmap',
            transformIndexHtml: (html) =>
              html.replace(
                '<head>',
                `<head>\n    <script type="importmap">{ "imports": { "three": "${THREE_CDN}/build/three.module.js", "three/examples/jsm/": "${THREE_CDN}/examples/jsm/" } }</script>`,
              ),
          },
        ]
      : [],
    build: {
      target: 'es2022',
      chunkSizeWarningLimit: 4000,
      outDir: artifact ? 'dist-artifact' : 'dist',
      minify: !artifact,
      rollupOptions: artifact ? { external: ['three', /^three\/examples\//] } : {},
    },
    optimizeDeps: { esbuildOptions: { target: 'es2022' } },
  }
})
