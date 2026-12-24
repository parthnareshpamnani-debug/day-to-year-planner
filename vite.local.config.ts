import { fileURLToPath, URL } from 'node:url';
import { defineConfig, mergeConfig } from 'vite';
import baseConfig from './vite.config';

export default mergeConfig(baseConfig, defineConfig({
  resolve: {
    alias: {
      '@appdeploy/client': fileURLToPath(new URL('./src/local-client.ts', import.meta.url)),
    },
  },
}));
