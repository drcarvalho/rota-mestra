export const handleTabListKeyDown = (event, keys, currentIndex, onSelectKey) => {
    const buttons = event.currentTarget.parentElement?.querySelectorAll('[role="tab"]');
    if (!buttons || buttons.length === 0 || !Array.isArray(keys) || keys.length === 0) return;

    let nextIndex = null;
    if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % keys.length;
    else if (event.key === 'ArrowLeft') nextIndex = (currentIndex - 1 + keys.length) % keys.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = keys.length - 1;
    if (nextIndex === null) return;

    event.preventDefault();
    onSelectKey(keys[nextIndex]);
    buttons[nextIndex]?.focus();
};
