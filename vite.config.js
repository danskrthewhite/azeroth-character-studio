import {defineConfig} from 'vite';
export default defineConfig(({mode}) => ({
  base:'./',
  define:{__ACS_ASSET_PROBE__:JSON.stringify(mode === 'asset-probe')},
}));
