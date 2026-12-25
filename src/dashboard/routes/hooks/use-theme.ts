import { useEffect, useState } from 'react';

type Theme = 'light' | 'dark';

export const useTheme = () => {
    const [theme, setTheme] = useState<Theme>(() => {
        if (typeof window === 'undefined') {
            return 'light';
        }
        const stored = localStorage.getItem('theme') as Theme | null;
        return stored ?? 'light';
    });

    useEffect(() => {
        const root = document.documentElement;

        root.classList.toggle('dark', theme === 'dark');

        localStorage.setItem('theme', theme);
    }, [theme]);

    const toggleTheme = () => {
        setTheme(prev => (prev === 'light' ? 'dark' : 'light'));
    };

    return { theme, toggleTheme };
};
