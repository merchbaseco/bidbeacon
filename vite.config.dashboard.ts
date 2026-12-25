import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import tsconfigPaths from 'vite-tsconfig-paths';

export default defineConfig(() => {
    const apiProxyTarget = process.env.BIDBEACON_DASHBOARD_API_PROXY_TARGET;

    const devServerHost = process.env.BIDBEACON_DEV_HOST || '127.0.0.1';

    return {
        plugins: [react(), tailwindcss(), tsconfigPaths()],
        root: 'src/dashboard',
        build: {
            outDir: '../../dist/dashboard',
            emptyOutDir: true,
        },
        server: {
            host: devServerHost,
            port: 4173,
            strictPort: false,
            proxy: {
                '/api': {
                    target: apiProxyTarget,
                    changeOrigin: true,
                    secure: true,
                    ws: true,
                },
            },
        },
    };
});
