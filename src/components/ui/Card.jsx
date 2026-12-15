import React from 'react';

const Card = ({
    children,
    variant = 'default',
    hover = false,
    className = '',
    ...props
}) => {
    const variantClass = variant === 'subtle'
        ? 'card-subtle'
        : variant === 'elevated'
            ? 'card-elevated'
            : '';

    return (
        <div
            className={['card', variantClass, hover ? 'card-hover' : '', className].filter(Boolean).join(' ')}
            {...props}
        >
            {children}
        </div>
    );
};

export default Card;
