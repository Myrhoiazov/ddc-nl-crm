import { memo } from 'react';

const LABEL_LENGTH = 4;

const shortenLabel = (label: string) => {
    const characters = [...label];
    return characters.length <= LABEL_LENGTH ? label : `${characters.slice(0, LABEL_LENGTH - 1).join('')}…`;
};

interface SeatMapLabelProps {
    className: string;
    label: string;
    x: number;
    y: number;
    ariaHidden?: boolean;
}

export const SeatMapLabel = memo(({ className, label, x, y, ariaHidden }: SeatMapLabelProps) => {
    const displayed = shortenLabel(label);
    return (
        <text
            className={className}
            x={x}
            y={y}
            textAnchor="middle"
            dominantBaseline="central"
            aria-hidden={ariaHidden}
            textLength={displayed !== label ? 24 : undefined}
            lengthAdjust="spacingAndGlyphs"
        >
            {displayed !== label && <title>{label}</title>}
            {displayed}
        </text>
    );
});
