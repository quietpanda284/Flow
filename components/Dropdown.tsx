import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';

export interface DropdownOption {
    value: string;
    label: string;
    leading?: React.ReactNode;
    disabled?: boolean;
}

interface DropdownProps {
    value: string;
    options: DropdownOption[];
    onChange: (value: string) => void;
    ariaLabel?: string;
    labelledBy?: string;
    placeholder?: string;
    placeholderValue?: string;
    disabled?: boolean;
    title?: string;
    className?: string;
    triggerClassName?: string;
    emptyMessage?: string;
}

// Shared visual language for every dropdown in the app (keep FocusTimer's category menu aligned with these).
export const DROPDOWN_TRIGGER_BASE =
    'bg-[#2a2d36] hover:bg-[#323640] border border-[#3f434e] rounded-lg flex items-center justify-between gap-2 text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-focus/60 disabled:opacity-50 disabled:cursor-not-allowed';
export const DROPDOWN_PANEL_BASE =
    'fixed z-[120] flex flex-col bg-[#1a1d24] border border-[#3f434e] rounded-lg shadow-xl overflow-hidden transition-all duration-200 ease-out';
export const dropdownPanelStateClass = (open: boolean) =>
    open ? 'opacity-100 scale-100 visible pointer-events-auto' : 'opacity-0 scale-95 invisible pointer-events-none';
export const DROPDOWN_OPTION_BASE =
    'flex items-center justify-between gap-2 p-3 text-sm transition-colors text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-focus/60';
export const dropdownOptionStateClass = (selected: boolean) =>
    selected ? 'bg-accent-focus/10 text-accent-focus' : 'text-gray-200 hover:bg-[#2a2d36]';
export const dropdownOptionClass = (selected: boolean) =>
    `w-full ${DROPDOWN_OPTION_BASE} ${dropdownOptionStateClass(selected)}`;

interface DropdownPosition {
    left: number;
    width: number;
    top?: number;
    bottom?: number;
    maxHeight: number;
    placement: 'down' | 'up';
}

export const Dropdown: React.FC<DropdownProps> = ({
    value,
    options,
    onChange,
    ariaLabel,
    labelledBy,
    placeholder = 'Select…',
    placeholderValue = '',
    disabled = false,
    title,
    className = '',
    triggerClassName = '',
    emptyMessage = 'No options',
}) => {
    const [isOpen, setIsOpen] = useState(false);
    const [position, setPosition] = useState<DropdownPosition | null>(null);
    const rootRef = useRef<HTMLDivElement>(null);
    const triggerRef = useRef<HTMLButtonElement>(null);
    const panelRef = useRef<HTMLDivElement>(null);
    const baseId = useId();
    const triggerId = `dropdown-trigger-${baseId}`;
    const panelId = `dropdown-panel-${baseId}`;

    const selectedOption = options.find(option => option.value === value);
    const isOpenAndEnabled = isOpen && !disabled;
    const isMuted = !selectedOption || selectedOption.value === placeholderValue;

    useEffect(() => {
        if (disabled) setIsOpen(false);
    }, [disabled]);

    // Close when clicking outside the trigger and the portaled panel.
    useEffect(() => {
        if (!isOpen) return;
        const handleClickOutside = (event: MouseEvent) => {
            const target = event.target as Node;
            if (!rootRef.current?.contains(target) && !panelRef.current?.contains(target)) {
                setIsOpen(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [isOpen]);

    // Position the portaled panel so it is never clipped by scrollable ancestors.
    useLayoutEffect(() => {
        if (!isOpen) return;

        const GAP = 8;
        const MAX_DROPDOWN_HEIGHT = 256;

        const updatePosition = () => {
            const trigger = triggerRef.current;
            if (!trigger) return;

            const rect = trigger.getBoundingClientRect();
            const width = Math.min(rect.width, window.innerWidth - 16);
            const left = Math.min(Math.max(8, rect.left), Math.max(8, window.innerWidth - width - 8));
            const spaceBelow = window.innerHeight - rect.bottom - GAP;
            const spaceAbove = rect.top - GAP;
            const openUp = spaceBelow < Math.min(MAX_DROPDOWN_HEIGHT, 200) && spaceAbove > spaceBelow;
            const available = Math.max(0, openUp ? spaceAbove : spaceBelow);
            const maxHeight = Math.max(120, Math.min(MAX_DROPDOWN_HEIGHT, available));

            setPosition({
                left,
                width,
                top: openUp ? undefined : rect.bottom + GAP,
                bottom: openUp ? window.innerHeight - rect.top + GAP : undefined,
                maxHeight,
                placement: openUp ? 'up' : 'down',
            });
        };

        updatePosition();
        window.addEventListener('resize', updatePosition);
        window.addEventListener('scroll', updatePosition, true);
        return () => {
            window.removeEventListener('resize', updatePosition);
            window.removeEventListener('scroll', updatePosition, true);
        };
    }, [isOpen]);

    const focusOption = (mode: 'selected' | 'first' | 'last' = 'selected') => {
        const panel = panelRef.current;
        if (!panel) return;
        const optionEls = Array.from(panel.querySelectorAll<HTMLButtonElement>('[data-dropdown-option]:not(:disabled)'));
        if (!optionEls.length) return;
        const selected = optionEls.find(option => option.getAttribute('aria-selected') === 'true');
        const target = mode === 'first'
            ? optionEls[0]
            : mode === 'last'
                ? optionEls[optionEls.length - 1]
                : selected ?? optionEls[0];
        target?.focus();
    };

    const openMenu = (focusMode: 'selected' | 'first' | 'last' = 'selected') => {
        if (disabled) return;
        setIsOpen(true);
        requestAnimationFrame(() => focusOption(focusMode));
    };

    const handleTriggerKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            if (!isOpen) {
                openMenu(event.key === 'ArrowUp' ? 'last' : 'selected');
            } else {
                focusOption(event.key === 'ArrowUp' ? 'last' : 'first');
            }
        } else if (event.key === 'Escape' && isOpen) {
            event.preventDefault();
            setIsOpen(false);
        }
    };

    const handlePanelKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
        if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            setIsOpen(false);
            triggerRef.current?.focus();
            return;
        }
        if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;

        const optionEls = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[data-dropdown-option]:not(:disabled)'));
        if (!optionEls.length) return;
        event.preventDefault();
        const currentIndex = optionEls.indexOf(document.activeElement as HTMLButtonElement);
        let nextIndex: number;
        if (event.key === 'Home') nextIndex = 0;
        else if (event.key === 'End') nextIndex = optionEls.length - 1;
        else if (event.key === 'ArrowDown') nextIndex = currentIndex < 0 ? 0 : (currentIndex + 1) % optionEls.length;
        else nextIndex = currentIndex < 0 ? optionEls.length - 1 : (currentIndex - 1 + optionEls.length) % optionEls.length;
        optionEls[nextIndex]?.focus();
    };

    const handleSelect = (nextValue: string) => {
        onChange(nextValue);
        setIsOpen(false);
        triggerRef.current?.focus();
    };

    return (
        <div ref={rootRef} data-dropdown-root="" className={`relative ${className}`}>
            <button
                ref={triggerRef}
                id={triggerId}
                type="button"
                onClick={() => !disabled && setIsOpen(prev => !prev)}
                onKeyDown={handleTriggerKeyDown}
                disabled={disabled}
                title={title}
                aria-haspopup="listbox"
                aria-expanded={isOpenAndEnabled}
                aria-controls={panelId}
                aria-label={labelledBy ? undefined : ariaLabel}
                aria-labelledby={labelledBy}
                className={`w-full ${DROPDOWN_TRIGGER_BASE} ${triggerClassName}`}
            >
                <span className="flex min-w-0 items-center gap-2">
                    {selectedOption?.leading}
                    <span className={`truncate font-medium ${isMuted ? 'text-gray-400' : ''}`}>
                        {selectedOption ? selectedOption.label : placeholder}
                    </span>
                </span>
                <ChevronDown
                    size={16}
                    aria-hidden="true"
                    className={`shrink-0 text-gray-400 transition-transform ${isOpenAndEnabled ? 'rotate-180' : ''}`}
                />
            </button>

            {createPortal(
                <div
                    ref={panelRef}
                    id={panelId}
                    role="listbox"
                    aria-labelledby={labelledBy}
                    aria-label={!labelledBy ? ariaLabel : undefined}
                    aria-hidden={!isOpenAndEnabled}
                    data-dropdown-panel=""
                    inert={isOpenAndEnabled ? undefined : true}
                    onKeyDown={handlePanelKeyDown}
                    style={{
                        left: position?.left ?? 0,
                        top: position?.top,
                        bottom: position?.bottom,
                        width: position?.width,
                        maxHeight: position?.maxHeight ?? 256,
                        transformOrigin: position?.placement === 'up' ? 'bottom' : 'top',
                        visibility: position ? undefined : 'hidden',
                    }}
                    className={`${DROPDOWN_PANEL_BASE} ${dropdownPanelStateClass(isOpenAndEnabled)}`}
                >
                    <div className="min-h-0 flex-1 overflow-y-auto custom-scrollbar">
                        {options.length === 0 ? (
                            <div className="p-3 text-center text-xs text-gray-500">{emptyMessage}</div>
                        ) : (
                            options.map(option => {
                                const isSelected = option.value === value;
                                return (
                                    <button
                                        key={option.value || '__empty__'}
                                        type="button"
                                        role="option"
                                        aria-selected={isSelected}
                                        data-dropdown-option
                                        disabled={option.disabled}
                                        onClick={() => handleSelect(option.value)}
                                        className={`${dropdownOptionClass(isSelected)} border-b border-[#2a2d36] last:border-0 disabled:cursor-not-allowed disabled:opacity-50`}
                                    >
                                        <span className="flex min-w-0 items-center gap-2">
                                            {option.leading}
                                            <span className="truncate">{option.label}</span>
                                        </span>
                                        {isSelected && <Check size={14} aria-hidden="true" className="shrink-0 text-accent-focus" />}
                                    </button>
                                );
                            })
                        )}
                    </div>
                </div>,
                document.body
            )}
        </div>
    );
};
