import { useCallback, useEffect, useRef, useState } from 'react';

// Сканер QR-кодов камерой устройства на встроенном в браузер BarcodeDetector. Там, где его нет
// (например, Safari на iPhone), страница работает с ручным вводом кода.

interface DetectedCode {
    rawValue: string;
}

interface QrDetector {
    detect(source: HTMLVideoElement): Promise<DetectedCode[]>;
}

type DetectorConstructor = new (options: { formats: string[] }) => QrDetector;

const SCAN_INTERVAL_MS = 300;
// Один и тот же код в кадре не отправляется повторно, пока билет держат перед камерой.
export const REPEAT_GUARD_MS = 4000;

export interface SeenCode {
    code: string;
    at: number;
}

export const isRepeatScan = (seen: SeenCode | null, code: string, now: number): boolean => (
    seen !== null && seen.code === code && now - seen.at < REPEAT_GUARD_MS
);

// BarcodeDetector ещё не входит в типы DOM, поэтому объявлен здесь.
declare global {
    interface Window {
        BarcodeDetector?: DetectorConstructor;
    }
}

const getDetectorConstructor = (): DetectorConstructor | null => window.BarcodeDetector ?? null;

export const isQrScannerSupported = (): boolean => (
    getDetectorConstructor() !== null && Boolean(navigator.mediaDevices?.getUserMedia)
);

export type ScannerState = 'idle' | 'starting' | 'scanning' | 'denied';

const stopStream = (stream: MediaStream | null) => stream?.getTracks().forEach((track) => track.stop());

export const useQrScanner = (onCode: (code: string) => void) => {
    const videoRef = useRef<HTMLVideoElement>(null);
    const streamRef = useRef<MediaStream | null>(null);
    const seenRef = useRef<SeenCode | null>(null);
    const [state, setState] = useState<ScannerState>('idle');

    const stop = useCallback(() => {
        stopStream(streamRef.current);
        streamRef.current = null;
        setState('idle');
    }, []);

    const start = useCallback(async () => {
        setState('starting');
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
            streamRef.current = stream;
            if (videoRef.current) {
                videoRef.current.srcObject = stream;
                await videoRef.current.play();
            }
            setState('scanning');
        } catch {
            setState('denied');
        }
    }, []);

    useEffect(() => {
        const Detector = getDetectorConstructor();
        if (state !== 'scanning' || !Detector) return undefined;
        const detector = new Detector({ formats: ['qr_code'] });
        const timer = window.setInterval(async () => {
            if (!videoRef.current) return;
            const [found] = await detector.detect(videoRef.current).catch(() => []);
            const now = Date.now();
            if (!found || isRepeatScan(seenRef.current, found.rawValue, now)) return;
            seenRef.current = { code: found.rawValue, at: now };
            onCode(found.rawValue);
        }, SCAN_INTERVAL_MS);
        return () => window.clearInterval(timer);
    }, [state, onCode]);

    // Камера выключается, когда страницу покидают.
    useEffect(() => () => stopStream(streamRef.current), []);

    return { videoRef, state, start, stop };
};
