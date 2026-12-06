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

export interface Sighting {
    seen: SeenCode;
    // Код нужно отправить на проверку; повторное появление того же кода только продлевает защиту.
    isNew: boolean;
}

// Пока билет держат перед камерой, отметка времени обновляется на каждом кадре: защита
// снимается через REPEAT_GUARD_MS после того, как код ушёл из кадра, а не после первого кадра.
// Иначе у гостя с билетом в руке зелёный «проход разрешён» сменился бы красным «уже использован».
export const noteSighting = (seen: SeenCode | null, code: string, now: number): Sighting => (
    { seen: { code, at: now }, isNew: !isRepeatScan(seen, code, now) }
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

// Камера: включение, выключение и поток. Отдельно от распознавания.
const useCamera = () => {
    const videoRef = useRef<HTMLVideoElement>(null);
    const streamRef = useRef<MediaStream | null>(null);
    // Камеру попросили выключить (или страницу покинули), пока браузер ещё спрашивал разрешение.
    const wantedRef = useRef(false);
    const [state, setState] = useState<ScannerState>('idle');

    const release = useCallback(() => {
        wantedRef.current = false;
        stopStream(streamRef.current);
        streamRef.current = null;
    }, []);

    const stop = useCallback(() => {
        release();
        setState('idle');
    }, [release]);

    const start = useCallback(async () => {
        wantedRef.current = true;
        setState('starting');
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
            if (!wantedRef.current) {
                stopStream(stream);
                return;
            }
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

    // Камера выключается, когда страницу покидают.
    useEffect(() => release, [release]);

    return { videoRef, state, start, stop };
};

type VideoRef = ReturnType<typeof useCamera>['videoRef'];

// Распознавание QR в кадре, пока камера включена.
const useDetection = (videoRef: VideoRef, isScanning: boolean, onCode: (code: string) => void) => {
    const seenRef = useRef<SeenCode | null>(null);

    useEffect(() => {
        const Detector = getDetectorConstructor();
        if (!isScanning || !Detector) return undefined;
        const detector = new Detector({ formats: ['qr_code'] });
        // Распознавание асинхронно: кадр, начатый до выключения камеры или смены сеанса,
        // не должен отметить проход после них.
        let isCurrent = true;
        const timer = window.setInterval(async () => {
            if (!videoRef.current) return;
            const [found] = await detector.detect(videoRef.current).catch(() => []);
            if (!isCurrent || !found) return;
            const sighting = noteSighting(seenRef.current, found.rawValue, Date.now());
            seenRef.current = sighting.seen;
            if (sighting.isNew) onCode(found.rawValue);
        }, SCAN_INTERVAL_MS);
        return () => {
            isCurrent = false;
            window.clearInterval(timer);
        };
    }, [videoRef, isScanning, onCode]);
};

export const useQrScanner = (onCode: (code: string) => void) => {
    const camera = useCamera();
    useDetection(camera.videoRef, camera.state === 'scanning', onCode);
    return camera;
};
