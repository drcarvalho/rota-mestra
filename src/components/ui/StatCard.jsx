import React from 'react';

const StatCard = ({
    label,
    value,
    subtext = null,
    icon = null,
    tone = 'neutral',
    subtle = false,
    className = ''
}) => {
    const iconToneClass = tone !== 'neutral' ? `stat-card-icon-${tone}` : '';
    const valueToneClass = tone !== 'neutral' ? `stat-card-value-${tone}` : '';

    return (
        <div className={['stat-card', subtle ? 'stat-card-subtle' : '', className].filter(Boolean).join(' ')}>
            <div className="stat-card-top">
                <span className="stat-card-label">{label}</span>
                {icon && (
                    <span className={['stat-card-icon', iconToneClass].filter(Boolean).join(' ')} aria-hidden="true">
                        {icon}
                    </span>
                )}
            </div>
            <div className={['stat-card-value tabular-nums', valueToneClass].filter(Boolean).join(' ')}>
                {value}
            </div>
            {subtext ? <div className="stat-card-sub tabular-nums">{subtext}</div> : null}
        </div>
    );
};

export default StatCard;
