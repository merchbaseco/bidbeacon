import { ThemeProvider } from 'next-themes';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router';
import { Toaster } from './components/ui/toast';
import { TRPCProvider } from './lib/trpc-provider';
import { router } from './router';

const rootElement = document.getElementById('root');
if (!rootElement) {
    throw new Error('Root element not found');
}

createRoot(rootElement).render(
    <StrictMode>
        <ThemeProvider attribute="class" defaultTheme="light" enableSystem={false}>
            <TRPCProvider>
                <RouterProvider router={router} />
                <Toaster position="bottom-right" />
            </TRPCProvider>
        </ThemeProvider>
    </StrictMode>
);
