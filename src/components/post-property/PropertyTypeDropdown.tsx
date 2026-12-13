'use client';

import React, { useState, useRef, useEffect, useId, useCallback } from 'react';
import { Building2, ChevronDown, Check, Home, LandPlot } from 'lucide-react';
import { CANONICAL_PROPERTY_TYPE_OPTIONS } from '../../domain/properties/canonicalContract';
import type { SubmissionPropertyType } from '../../domain/propertySubmission/validation';

export interface PropertyTypeDropdownProps {
  id: string;
  value: SubmissionPropertyType | '';
  onChange: (nextValue: SubmissionPropertyType) => void;
  placeholder?: string;
  variant?: 'hero' | 'wizard';
  hasError?: boolean;
  ariaDescribedBy?: string;
  ariaLabel?: string;
  disabled?: boolean;
}

export function PropertyTypeDropdown({
  id,
  value,
  onChange,
  placeholder = 'Select property type',
  variant = 'wizard',
  hasError = false,
  ariaDescribedBy,
  ariaLabel,
  disabled = false,
}: PropertyTypeDropdownProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState<number>(() => {
    const idx = CANONICAL_PROPERTY_TYPE_OPTIONS.findIndex((opt) => opt.value === value);
    return idx >= 0 ? idx : 0;
  });
  const [openUpward, setOpenUpward] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listboxRef = useRef<HTMLUListElement>(null);
  const typeaheadBufferRef = useRef('');
  const typeaheadTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const instanceId = useId();
  const listboxId = `${id || instanceId}-listbox`;

  const selectedOption =
    CANONICAL_PROPERTY_TYPE_OPTIONS.find((opt) => opt.value === value) ?? null;

  const computeDropdownPlacement = useCallback(() => {
    if (!triggerRef.current || typeof window === 'undefined') return;
    const rect = triggerRef.current.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    const estimatedMenuHeight = 320;
    setOpenUpward(spaceBelow < estimatedMenuHeight && spaceAbove > spaceBelow);
  }, []);

  const openMenu = useCallback(
    (initialHighlightIndex?: number) => {
      if (disabled) return;
      computeDropdownPlacement();
      const selectedIdx = CANONICAL_PROPERTY_TYPE_OPTIONS.findIndex(
        (opt) => opt.value === value
      );
      setHighlightedIndex(
        typeof initialHighlightIndex === 'number'
          ? initialHighlightIndex
          : selectedIdx >= 0
          ? selectedIdx
          : 0
      );
      setIsOpen(true);
    },
    [computeDropdownPlacement, disabled, value]
  );

  const closeMenu = useCallback((returnFocus = false) => {
    setIsOpen(false);
    if (returnFocus) {
      triggerRef.current?.focus();
    }
  }, []);

  const selectOptionAt = useCallback(
    (index: number) => {
      const option = CANONICAL_PROPERTY_TYPE_OPTIONS[index];
      if (!option) return;
      onChange(option.value);
      setIsOpen(false);
      triggerRef.current?.focus();
    },
    [onChange]
  );

  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDownOutside = (event: MouseEvent | TouchEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    };

    const handleWindowResizeOrScroll = () => {
      computeDropdownPlacement();
    };

    document.addEventListener('mousedown', handlePointerDownOutside);
    document.addEventListener('touchstart', handlePointerDownOutside);
    window.addEventListener('resize', handleWindowResizeOrScroll);
    window.addEventListener('scroll', handleWindowResizeOrScroll, true);

    return () => {
      document.removeEventListener('mousedown', handlePointerDownOutside);
      document.removeEventListener('touchstart', handlePointerDownOutside);
      window.removeEventListener('resize', handleWindowResizeOrScroll);
      window.removeEventListener('scroll', handleWindowResizeOrScroll, true);
    };
  }, [isOpen, computeDropdownPlacement]);

  useEffect(() => {
    if (!isOpen || !listboxRef.current) return;
    const optionEl = listboxRef.current.querySelector<HTMLElement>(
      `[data-option-index="${highlightedIndex}"]`
    );
    optionEl?.scrollIntoView({ block: 'nearest' });
  }, [isOpen, highlightedIndex]);

  useEffect(() => {
    return () => {
      if (typeaheadTimeoutRef.current) {
        clearTimeout(typeaheadTimeoutRef.current);
      }
    };
  }, []);

  const handleTypeahead = (char: string) => {
    if (typeaheadTimeoutRef.current) {
      clearTimeout(typeaheadTimeoutRef.current);
    }
    typeaheadBufferRef.current += char.toLowerCase();
    typeaheadTimeoutRef.current = setTimeout(() => {
      typeaheadBufferRef.current = '';
    }, 500);

    const query = typeaheadBufferRef.current;
    const matchIndex = CANONICAL_PROPERTY_TYPE_OPTIONS.findIndex((opt) =>
      opt.label.toLowerCase().startsWith(query)
    );
    if (matchIndex >= 0) {
      if (!isOpen) {
        openMenu(matchIndex);
      } else {
        setHighlightedIndex(matchIndex);
      }
    }
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;

    switch (event.key) {
      case 'ArrowDown': {
        event.preventDefault();
        if (!isOpen) {
          openMenu();
        } else {
          setHighlightedIndex((prev) =>
            prev < CANONICAL_PROPERTY_TYPE_OPTIONS.length - 1 ? prev + 1 : 0
          );
        }
        break;
      }
      case 'ArrowUp': {
        event.preventDefault();
        if (!isOpen) {
          openMenu(CANONICAL_PROPERTY_TYPE_OPTIONS.length - 1);
        } else {
          setHighlightedIndex((prev) =>
            prev > 0 ? prev - 1 : CANONICAL_PROPERTY_TYPE_OPTIONS.length - 1
          );
        }
        break;
      }
      case 'Home': {
        if (isOpen) {
          event.preventDefault();
          setHighlightedIndex(0);
        }
        break;
      }
      case 'End': {
        if (isOpen) {
          event.preventDefault();
          setHighlightedIndex(CANONICAL_PROPERTY_TYPE_OPTIONS.length - 1);
        }
        break;
      }
      case 'Enter':
      case ' ': {
        event.preventDefault();
        if (!isOpen) {
          openMenu();
        } else {
          selectOptionAt(highlightedIndex);
        }
        break;
      }
      case 'Escape': {
        if (isOpen) {
          event.preventDefault();
          event.stopPropagation();
          closeMenu(true);
        }
        break;
      }
      case 'Tab': {
        if (isOpen) {
          setIsOpen(false);
        }
        break;
      }
      default: {
        if (
          event.key.length === 1 &&
          !event.ctrlKey &&
          !event.metaKey &&
          !event.altKey
        ) {
          event.preventDefault();
          handleTypeahead(event.key);
        }
        break;
      }
    }
  };

  const activeOptionId =
    isOpen && CANONICAL_PROPERTY_TYPE_OPTIONS[highlightedIndex]
      ? `${id || instanceId}-option-${CANONICAL_PROPERTY_TYPE_OPTIONS[highlightedIndex].value}`
      : undefined;

  const isHero = variant === 'hero';
  const TriggerIcon =
    value === 'INDEPENDENT_HOUSE' || value === 'VILLA'
      ? Home
      : value === 'PLOT'
      ? LandPlot
      : Building2;

  return (
    <div ref={containerRef} className="relative w-full">
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={listboxId}
        aria-activedescendant={activeOptionId}
        aria-invalid={hasError || undefined}
        aria-describedby={ariaDescribedBy}
        aria-label={ariaLabel}
        onClick={() => (isOpen ? closeMenu() : openMenu())}
        onKeyDown={handleKeyDown}
        className={`group flex w-full items-center justify-between text-left transition-all focus:outline-none ${
          isHero
            ? 'min-h-[46px] rounded-xl px-3.5 py-2.5 text-sm font-medium'
            : 'min-h-[46px] rounded-xl px-3.5 py-2.5 text-sm font-medium'
        } ${
          hasError
            ? 'border border-red-400 bg-red-50/40 focus:border-red-500 focus:ring-2 focus:ring-red-200'
            : isOpen
            ? 'border border-[#E85D3F] bg-white ring-2 ring-[#E85D3F]/15'
            : isHero
            ? 'border border-[#DDD7CF] bg-white hover:border-[#ABA59E] focus:border-[#E85D3F] focus:ring-2 focus:ring-[#E85D3F]/15'
            : 'border border-[#DDD7CF] bg-white hover:border-[#ABA59E] focus:border-[#E85D3F] focus:ring-2 focus:ring-[#E85D3F]/15'
        } ${disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <TriggerIcon
            aria-hidden="true"
            className={`h-4 w-4 shrink-0 ${
              selectedOption ? 'text-[#C86D56]' : 'text-[#8C8479]'
            }`}
          />
          <span
            className={`truncate font-body ${
              selectedOption ? 'text-[#1A1918]' : 'text-[#8C8479]'
            }`}
          >
            {selectedOption ? selectedOption.label : placeholder}
          </span>
        </span>
        <ChevronDown
          aria-hidden="true"
          className={`ml-2 h-4 w-4 shrink-0 text-[#5C554B] transition-transform duration-150 ${
            isOpen ? 'rotate-180 text-[#E85D3F]' : 'group-hover:text-[#111111]'
          }`}
        />
      </button>

      {isOpen && (
        <ul
          ref={listboxRef}
          id={listboxId}
          role="listbox"
          aria-labelledby={id}
          tabIndex={-1}
          className={`absolute left-0 right-0 z-50 max-h-72 overflow-y-auto rounded-xl border border-black/10 bg-white p-1.5 shadow-[0_12px_32px_-8px_rgba(17,17,17,0.16)] ring-1 ring-black/5 focus:outline-none ${
            openUpward ? 'bottom-full mb-1.5' : 'top-full mt-1.5'
          }`}
        >
          {CANONICAL_PROPERTY_TYPE_OPTIONS.map((option, index) => {
            const isSelected = option.value === value;
            const isHighlighted = index === highlightedIndex;
            const optionId = `${id || instanceId}-option-${option.value}`;

            return (
              <li
                key={option.value}
                id={optionId}
                role="option"
                aria-selected={isSelected}
                data-option-index={index}
                data-value={option.value}
                onMouseEnter={() => setHighlightedIndex(index)}
                onMouseDown={(e) => {
                  // Prevent trigger blur before selection completes
                  e.preventDefault();
                }}
                onClick={() => selectOptionAt(index)}
                className={`flex min-h-[44px] cursor-pointer select-none items-center justify-between rounded-lg px-3.5 py-2.5 text-sm transition-colors ${
                  isSelected
                    ? 'bg-[#FFF5F2] font-semibold text-[#111111]'
                    : isHighlighted
                    ? 'bg-[#FAF7F2] font-medium text-[#111111]'
                    : 'font-medium text-[#2A2622] hover:bg-[#FAF7F2]'
                }`}
              >
                <span className="truncate font-body">{option.label}</span>
                {isSelected && (
                  <Check
                    aria-hidden="true"
                    className="ml-2 h-4 w-4 shrink-0 text-[#E85D3F]"
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
