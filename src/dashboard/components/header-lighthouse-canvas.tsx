import { useEffect, useRef } from 'react';
import { createLighthouseScene } from './header-lighthouse-scene';

export const HeaderLighthouseCanvas = ({ onReady }: { onReady: () => void }) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);

    useEffect(() => {
        const canvas = canvasRef.current;
        const header = canvas?.parentElement;
        if (!(canvas && header)) {
            return;
        }

        let lighthouse: ReturnType<typeof createLighthouseScene>;
        try {
            lighthouse = createLighthouseScene(canvas);
        } catch {
            return;
        }

        const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
        let angle = REST_ANGLE;
        let frame = 0;
        let lastTime: number | null = null;
        let isOnScreen = true;
        let hasRendered = false;

        const draw = () => {
            lighthouse.render(angle, !reducedMotion.matches);
            if (!hasRendered) {
                hasRendered = true;
                onReady();
            }
        };
        const tick = (time: number) => {
            if (lastTime !== null) {
                angle += ((time - lastTime) / 1000) * RADIANS_PER_SECOND;
            }
            lastTime = time;
            draw();
            frame = requestAnimationFrame(tick);
        };
        const sync = () => {
            const shouldRun = isOnScreen && !document.hidden && !reducedMotion.matches;
            if (shouldRun && frame === 0) {
                lastTime = null;
                frame = requestAnimationFrame(tick);
            } else if (!shouldRun && frame !== 0) {
                cancelAnimationFrame(frame);
                frame = 0;
            }
            if (reducedMotion.matches) {
                angle = REST_ANGLE;
                draw();
            }
        };
        const resize = () => {
            lighthouse.resize(header.clientWidth, window.devicePixelRatio);
            draw();
        };

        const resizeObserver = new ResizeObserver(resize);
        resizeObserver.observe(header);
        const intersectionObserver = new IntersectionObserver(([entry]) => {
            isOnScreen = entry?.isIntersecting ?? true;
            sync();
        });
        intersectionObserver.observe(canvas);
        document.addEventListener('visibilitychange', sync);
        reducedMotion.addEventListener('change', sync);
        resize();
        sync();

        return () => {
            cancelAnimationFrame(frame);
            resizeObserver.disconnect();
            intersectionObserver.disconnect();
            document.removeEventListener('visibilitychange', sync);
            reducedMotion.removeEventListener('change', sync);
            lighthouse.dispose();
        };
    }, [onReady]);

    return <canvas className="header-lighthouse-canvas" ref={canvasRef} />;
};

const RADIANS_PER_SECOND = (Math.PI * 2) / 10;
const REST_ANGLE = (70 * Math.PI) / 180;
