import React from 'react';

const VARIANT_MAP = {
    primary: 'btn-primary',
    p: 'btn-primary',
    secondary: 'btn-secondary',
    success: 'btn-success',
    'success-soft': 'btn-success-soft',
    outline: 'btn-outline',
    o: 'btn-outline',
    danger: 'btn-danger',
    'danger-soft': 'btn-danger-soft',
    ghost: 'btn-ghost'
};

const Button = ({
    children,
    variant = 'primary',
    size = 'md',
    fullWidth = false,
    className = '',
    style = {},
    type = 'button',
    ...props
}) => {
    const sizeClass = size === 'sm' ? 'btn-sm' : size === 'lg' ? 'btn-lg' : '';
    const widthClass = fullWidth ? 'btn-full' : '';
    const variantClass = VARIANT_MAP[variant] || 'btn-outline';

    return (
        <button
            type={type}
            className={['btn', variantClass, sizeClass, widthClass, className].filter(Boolean).join(' ')}
            style={style}
            {...props}
        >
            {children}
        </button>
    );
};

export default Button;
