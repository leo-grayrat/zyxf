import {defineConfig,mergeConfig} from 'vite';
import base from './vite.config.js';
export default mergeConfig(base,defineConfig({build:{sourcemap:true,rollupOptions:{input:{profile:'cache-bench.html',actual:'cache-actual.html'}}}}));