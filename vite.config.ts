import { defineConfig } from 'vite';
import pwa from './pwa-plugin.js';

// Relative asset URLs, so the build works under the GitHub Pages /element-sand/ path.
export default defineConfig({ plugins: [pwa()], base: './' });
