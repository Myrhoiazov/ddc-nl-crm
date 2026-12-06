import { FormEvent, memo, useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Page } from '@/widgets/Page/Page';
import { Button, ButtonTheme } from '@/shared/ui/Button';
import { Input } from '@/shared/ui/Input';
import { Select } from '@/shared/ui/Select';
import { Text } from '@/shared/ui/Text/Text';
import { VStack } from '@/shared/ui/Stack';
import { CheckInResultCard } from './CheckInResultCard';
import s from './TicketingCheckInPage.module.scss';
import type { CheckInStats } from './ticketingCheckInApi';
import { useCheckIn } from './useCheckIn';
import { isQrScannerSupported, useQrScanner } from './useQrScanner';

const MIN_CODE_LENGTH = 8;

const EntranceCounter = memo(({ stats }: { stats: CheckInStats }) => {
    const { t } = useTranslation();

    return (
        <p className={s.counter} role="status">
            <strong>{stats.used}</strong>
            <span>{` / ${stats.total} `}</span>
            <span className={s.muted}>{t('прошло')}</span>
        </p>
    );
});

interface ScanControlProps {
    isBusy: boolean;
    onCode: (code: string) => void;
}

const ManualCodeForm = memo(({ isBusy, onCode }: ScanControlProps) => {
    const { t } = useTranslation();
    const [code, setCode] = useState('');
    const handleSubmit = useCallback((event: FormEvent) => {
        event.preventDefault();
        onCode(code.trim());
        setCode('');
    }, [onCode, code]);

    return (
        <form className={s.manual} onSubmit={handleSubmit}>
            <Input label={t('Код билета')} value={code} onChange={setCode} fullWidth />
            <Button type="submit" theme={ButtonTheme.BACKGROUND} disabled={isBusy || code.trim().length < MIN_CODE_LENGTH}>
                {t('Проверить')}
            </Button>
        </form>
    );
});

const CameraScanner = memo(({ onCode }: Pick<ScanControlProps, 'onCode'>) => {
    const { t } = useTranslation();
    const { videoRef, state, start, stop } = useQrScanner(onCode);
    const isOn = state === 'scanning' || state === 'starting';

    if (!isQrScannerSupported()) {
        return <p className={s.muted}>{t('Этот браузер не умеет сканировать QR-код камерой. Введите короткий код с билета вручную.')}</p>;
    }

    return (
        <div className={s.camera}>
            {/* Видео остаётся в разметке и скрывается: поток подключается к уже существующему элементу. */}
            <video ref={videoRef} className={s.video} hidden={!isOn} muted playsInline aria-label={t('Камера сканера')} />
            {state === 'denied' && <p className={s.error} role="alert">{t('Нет доступа к камере. Разрешите его в браузере или введите код вручную.')}</p>}
            <Button theme={isOn ? ButtonTheme.OUTLINE : ButtonTheme.BACKGROUND} onClick={isOn ? stop : start}>
                {isOn ? t('Выключить камеру') : t('Сканировать камерой')}
            </Button>
        </div>
    );
});

const CheckInContent = () => {
    const { t } = useTranslation();
    const page = useCheckIn();
    const options = page.sessions.map((session) => ({ value: String(session.id), content: session.label }));

    if (page.loadError) return <span className={s.error} role="alert">{t('Не удалось загрузить сеансы.')}</span>;

    return (
        <>
            <Select
                label={t('Сеанс')}
                defaultValue={t('Выберите сеанс')}
                value={page.sessionId === null ? '' : String(page.sessionId)}
                onChange={(value) => page.selectSession(Number(value))}
                options={options}
            />
            {page.sessionId !== null && (
                <>
                    {page.stats && <EntranceCounter stats={page.stats} />}
                    <CameraScanner onCode={page.scan} />
                    <ManualCodeForm isBusy={page.isBusy} onCode={page.scan} />
                    {page.hasFailed && <span className={s.error} role="alert">{t('Нет связи с сервером. Проход не отмечен — повторите.')}</span>}
                    {page.outcome && <CheckInResultCard outcome={page.outcome} onUndo={page.undo} />}
                </>
            )}
        </>
    );
};

const TicketingCheckInPage = memo(() => {
    const { t } = useTranslation();

    return (
        <Page>
            <VStack max gap="16" className={s.page}>
                <div>
                    <Text title={t('Вход')} size="l" bold />
                    <Text text={t('Проверка билетов на входе: сканируйте QR-код или введите короткий код с билета.')} size="s" className={s.subtitle} />
                </div>
                <CheckInContent />
            </VStack>
        </Page>
    );
});

export default TicketingCheckInPage;
