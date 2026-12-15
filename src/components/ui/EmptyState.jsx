import React from 'react';

const EmptyState = ({
    icon = null,
    title,
    description = null,
    action = null,
    className = ''
}) => {
    return (
        <div className={['empty-inline-state', className].filter(Boolean).join(' ')}>
            {icon && (
                <span className="empty-inline-badge" aria-hidden="true">
                    {icon}
                </span>
            )}
            <p className="empty-inline-title">{title}</p>
            {description ? <p className="clean-muted">{description}</p> : null}
            {action ? <div style={{ marginTop: '0.35rem' }}>{action}</div> : null}
        </div>
    );
};

export default EmptyState;
