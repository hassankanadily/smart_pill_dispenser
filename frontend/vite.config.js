import {defineConfig,loadEnv} from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig(({mode})=>{
 const env=loadEnv(mode,process.cwd(),'VITE_');
 const proxy={'/api':{target:env.VITE_DEV_PROXY_TARGET||'http://127.0.0.1:5000',changeOrigin:true},'/health':{target:env.VITE_DEV_PROXY_TARGET||'http://127.0.0.1:5000',changeOrigin:true}};
 return {plugins:[react()],server:{proxy},preview:{proxy}};
});
