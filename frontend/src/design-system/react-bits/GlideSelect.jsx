'use client';

import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { HugeiconsIcon } from '@hugeicons/react';
import { ArrowDown01Icon, Tick02Icon } from '@hugeicons/core-free-icons';

import './GlideSelect.css';

const SIZES = {
  sm: { chip: 28, row: 26, font: 12 },
  md: { chip: 32, row: 30, font: 13 },
  lg: { chip: 44, row: 40, font: 14 }
};
const GAP = 1;
const MENU_GAP = 6;
const DEFAULT_OPTIONS = ['One', 'Two', 'Three'];

const norm = o => (typeof o === 'string' ? { value: o, label: o } : o);
const textOf = it => (typeof it.label === 'string' ? it.label : it.value);
const typeaheadIndex = (items, from, ch) => {
  const c = ch.toLowerCase();
  const n = items.length;
  for (let k = 1; k <= n; k++) {
    const i = (from + k) % n;
    if (textOf(items[i]).toLowerCase().startsWith(c)) return i;
  }
  return from;
};

export default function GlideSelect({
  options = DEFAULT_OPTIONS,
  value,
  defaultValue,
  onChange,
  placeholder = 'Select…',
  showTags = true,
  accentColor = '#f5f5f5',
  surfaceColor = '#27272a',
  highlightColor = '#3f3f46',
  textColor = '#f5f5f5',
  size = 'md',
  radius = 10,
  menuWidth = 176,
  placement = 'bottom',
  align = 'left',
  popDuration = 180,
  glideDuration = 220,
  rememberPosition = true,
  disabled = false,
  searchable = false,
  allowCustomValue = false,
  maxLength,
  required = false,
  ariaLabel = 'Select',
  className = '',
  id: controlId,
  'aria-describedby': describedBy,
  'aria-invalid': invalid
}) {
  const [query, setQuery] = useState('');
  const [inner, setInner] = useState(defaultValue ?? '');
  const current = value ?? inner;
  const optionItems = options.map(norm);
  const allItems = allowCustomValue && current && !optionItems.some(it => it.value === current)
    ? [...optionItems, { value: current, label: current }]
    : optionItems;
  const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const matches = searchable ? allItems.filter(it => terms.every(term => textOf(it).toLocaleLowerCase().includes(term))) : allItems;
  const customValue = query.trim();
  const items = searchable && allowCustomValue && customValue && (maxLength === undefined || customValue.length <= maxLength) && !allItems.some(it => it.value === customValue)
    ? [...matches, { value: customValue, label: `使用「${customValue}」` }]
    : matches;
  const selected = items.findIndex(it => it.value === current);
  const currentOption = allItems.find(it => it.value === current);
  const searchRef = useRef(null);
  const nativeRef = useRef(null);
  const notifyNative = useRef(false);
  const [nativeInvalid, setNativeInvalid] = useState(false);
  const [phase, setPhase] = useState('closed');
  const [active, setActive] = useState(null);
  const [side, setSide] = useState(placement);
  const [position, setPosition] = useState({ left: 0, top: 0, width: menuWidth, maxHeight: undefined });
  const rootRef = useRef(null);
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const pillRef = useRef(null);
  const instant = useRef(false);
  const closeTimer = useRef(undefined);
  const scrub = useRef(null);
  const id = useId();
  const portalRoot = searchable ? triggerRef.current?.closest('[role=dialog]') ?? document.body : document.body;
  const S = SIZES[size] ?? SIZES.md;
  const step = S.row + GAP;
  const popOut = Math.round((popDuration * 2) / 3);

  useLayoutEffect(() => {
    if (phase !== 'open') return;
    const el = menuRef.current;
    const root = rootRef.current;
    if (!el || !root) return;
    // Project adaptation: portal past the catalog's clipped workspace and clamp to the viewport.
    const placeMenu = () => {
      const r = triggerRef.current.getBoundingClientRect();
      const inset = 8;
      const height = Math.min(el.scrollHeight, searchable ? 360 : Infinity);
      const modal = searchable ? triggerRef.current.closest('[role=dialog]') : null;
      const bounds = modal?.getBoundingClientRect();
      const leftBound = bounds ? Math.max(inset, bounds.left + inset) : inset;
      const rightBound = bounds ? Math.min(window.innerWidth - inset, bounds.right - inset) : window.innerWidth - inset;
      const topBound = bounds ? Math.max(inset, bounds.top + inset) : inset;
      const bottomBound = bounds ? Math.min(window.innerHeight - inset, bounds.bottom - inset) : window.innerHeight - inset;
      const offset = modal && getComputedStyle(modal).transform !== 'none' ? bounds : { left: 0, top: 0 };
      const below = Math.max(0, bottomBound - r.bottom - MENU_GAP);
      const above = Math.max(0, r.top - MENU_GAP - topBound);
      const preferred = placement === 'bottom' ? below : above;
      const opposite = placement === 'bottom' ? above : below;
      const nextSide = preferred < height && opposite > preferred
        ? placement === 'bottom' ? 'top' : 'bottom'
        : placement;
      const available = nextSide === 'bottom' ? below : above;
      const width = Math.min(Math.max(menuWidth, r.width), rightBound - leftBound);
      const left = align === 'left' ? r.left : r.right - width;
      setSide(nextSide);
      setPosition({
        left: Math.max(leftBound, Math.min(left, rightBound - width)) - offset.left,
        top: (nextSide === 'bottom' ? r.bottom + MENU_GAP : r.top - MENU_GAP - Math.min(height, available)) - offset.top,
        width,
        maxHeight: available
      });
    };
    placeMenu();
    window.addEventListener('resize', placeMenu);
    window.addEventListener('scroll', placeMenu, true);
    return () => {
      window.removeEventListener('resize', placeMenu);
      window.removeEventListener('scroll', placeMenu, true);
    };
  }, [phase, items.length, query, searchable, placement, align, menuWidth]);

  useLayoutEffect(() => {
    if (phase !== 'open') return;
    const el = menuRef.current;
    if (!el) return;
    // Upstream shares `instant` with the pill; it must not suppress every menu pop.
    el.style.transitionDuration = '';
    el.dataset.state = 'closed';
    void el.offsetHeight;
    el.dataset.state = 'open';
    const p = pillRef.current;
    if (p) {
      p.style.transition = 'none';
      p.style.transform = `translateY(${Math.max(0, selected) * step}px)`;
      p.style.opacity = '0';
      void p.offsetHeight;
      p.style.transition = '';
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  useLayoutEffect(() => {
    const p = pillRef.current;
    if (!p || phase !== 'open') return;
    if (active === null) {
      p.style.opacity = '0';
      return;
    }
    const jump = instant.current || p.style.opacity !== '1';
    p.style.transitionDuration = jump ? '0ms, 150ms' : '';
    p.style.transform = `translateY(${active * step}px)`;
    p.style.opacity = '1';
    instant.current = false;
  }, [active, phase, step]);

  const open = viaKey => {
    if (disabled) return;
    clearTimeout(closeTimer.current);
    instant.current = true;
    setQuery('');
    const index = allItems.findIndex(it => it.value === current);
    setActive(index >= 0 ? index : viaKey ? 0 : null);
    setPhase('open');
  };
  const close = mode => {
    setActive(null);
    clearTimeout(closeTimer.current);
    const el = menuRef.current;
    if (mode === 'instant' || !el) {
      setPhase('closed');
      return;
    }
    el.style.transitionDuration = '';
    el.dataset.state = 'closed';
    setPhase('closing');
    closeTimer.current = setTimeout(() => setPhase('closed'), popOut + 20);
  };
  const pick = (i, viaKey) => {
    const it = items[i];
    if (!it) {
      close('instant');
      return;
    }
    if (it.value !== current) {
      if (value === undefined) setInner(it.value);
      if (searchable) notifyNative.current = true;
      setNativeInvalid(false);
      onChange?.(it.value, it);
      if (!viaKey && rootRef.current) rootRef.current.dataset.swap = '';
    }
    close('instant');
    triggerRef.current?.focus({ preventScroll: true });
  };

  const onTriggerKey = e => {
    if (e.nativeEvent?.isComposing) return;
    const k = e.key;
    const n = items.length;
    const cur = active ?? Math.max(0, selected);
    if (phase !== 'open') {
      if (k === 'Enter' || k === ' ' || k === 'ArrowDown' || k === 'ArrowUp') {
        e.preventDefault();
        open(true);
      }
      return;
    }
    if (!items.length && !['Escape', 'Tab'].includes(k)) { if (['Enter','ArrowDown','ArrowUp'].includes(k)) e.preventDefault(); return; }
    const go = i => {
      e.preventDefault();
      instant.current = true;
      setActive(Math.min(n - 1, Math.max(0, i)));
    };
    if (k === 'ArrowDown' || k === 'ArrowUp') go(active === null ? cur : cur + (k === 'ArrowDown' ? 1 : -1));
    else if (k === 'Home' || k === 'End') go(k === 'Home' ? 0 : n - 1);
    else if (k === 'Enter' || k === ' ') {
      e.preventDefault();
      pick(cur, true);
    } else if (k === 'Escape' || k === 'Tab') {
      if (k === 'Escape') e.preventDefault();
      close('instant');
    } else if (k.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) go(typeaheadIndex(items, cur, k));
  };

  useEffect(() => {
    if (phase === 'closed') return undefined;
    const onDown = e => {
      if (!rootRef.current?.contains(e.target) && !menuRef.current?.contains(e.target)) close('pop');
    };
    const onFocus = e => {
      if (!rootRef.current?.contains(e.target) && !menuRef.current?.contains(e.target)) close('instant');
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('focusin', onFocus);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('focusin', onFocus);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);
  useEffect(() => {
    if (disabled && phase !== 'closed') close('instant');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [disabled]);
  useEffect(() => () => clearTimeout(closeTimer.current), []);

  useEffect(() => {
    if (searchable && phase === 'open') searchRef.current?.focus({ preventScroll: true });
  }, [searchable, phase]);
  useEffect(() => {
    if (notifyNative.current) {
      notifyNative.current = false;
      nativeRef.current?.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }, [current]);
  useEffect(() => {
    if (searchable && phase === 'open' && active !== null) {
      menuRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView?.({ block: 'nearest' });
    }
  }, [searchable, active, phase, query]);

  const rowAt = y => {
    const s = scrub.current;
    if (!s) return null;
    const i = Math.floor((y - s.top) / step);
    return i >= 0 && i < items.length ? i : null;
  };
  const onListDown = e => {
    if (scrub.current) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Pointer capture is optional when the pointer has already been released.
    }
    scrub.current = { id: e.pointerId, top: e.currentTarget.getBoundingClientRect().top };
    instant.current = true;
    setActive(rowAt(e.clientY));
  };
  const onListMove = e => {
    if (!scrub.current || scrub.current.id !== e.pointerId) return;
    const i = rowAt(e.clientY);
    if (i !== active) setActive(i);
  };
  const onListUp = e => {
    if (!scrub.current || scrub.current.id !== e.pointerId) return;
    const i = e.type === 'pointerup' ? rowAt(e.clientY) : null;
    scrub.current = null;
    if (i !== null) pick(i, false);
    else if (!rememberPosition) setActive(null);
  };
  const onListOver = e => {
    if (e.pointerType === 'touch' || scrub.current) return;
    const row = e.target.closest('[data-index]');
    if (!row) return;
    const i = Number(row.dataset.index);
    if (i !== active) setActive(i);
  };

  const origin = `${side === 'bottom' ? 'top' : 'bottom'} ${align}`;
  const variables = {
    '--gs-accent': accentColor,
    '--gs-surface': surfaceColor,
    '--gs-highlight': highlightColor,
    '--gs-text': textColor,
    '--gs-radius': `${radius}px`,
    '--gs-inner-radius': `${Math.max(3, radius - 4)}px`,
    '--gs-chip': `${S.chip}px`,
    '--gs-row': `${S.row}px`,
    '--gs-font': `${S.font}px`,
    '--gs-menu-w': `${menuWidth}px`,
    '--gs-pop': `${popDuration}ms`,
    '--gs-pop-out': `${popOut}ms`,
    '--gs-glide': `${glideDuration}ms`,
    '--gs-origin': origin
  };
  return (
    <div
      ref={rootRef}
      className={`glide-select${className ? ` ${className}` : ''}`}
      data-size={size}
      data-searchable={searchable || undefined}
      data-disabled={disabled ? '' : undefined}
      style={variables}
      onAnimationEnd={e => {
        if (e.animationName === 'gs-swap' && rootRef.current) delete rootRef.current.dataset.swap;
      }}
    >
      <button
        ref={triggerRef}
        id={controlId}
        type="button"
        value={current}
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={phase === 'open'}
        aria-controls={phase === 'open' ? `${id}-list` : undefined}
        aria-activedescendant={phase === 'open' && active !== null ? `${id}-${active}` : undefined}
        aria-label={ariaLabel || undefined}
        aria-describedby={describedBy}
        aria-invalid={invalid || nativeInvalid || undefined}
        aria-required={required || undefined}
        disabled={disabled}
        className="glide-select__trigger"
        onPointerDown={e => {
          if (e.button !== 0 || disabled) return;
          if (searchable) e.preventDefault();
          e.currentTarget.focus({ preventScroll: true });
          if (phase === 'open') close('pop');
          else open(false);
        }}
        onKeyDown={onTriggerKey}
        onClick={e => {
          // Assistive technology may activate the button without a pointer event.
          if (e.detail !== 0 || disabled) return;
          if (phase === 'open') close('pop');
          else open(true);
        }}
      >
        <span className="glide-select__label" key={current} data-empty={!currentOption ? '' : undefined}>
          {currentOption ? currentOption.label : placeholder}
        </span>
        <span className="glide-select__chevron" aria-hidden="true">
          <HugeiconsIcon icon={ArrowDown01Icon} size={12} strokeWidth={2.5} />
        </span>
      </button>
      {searchable && <select ref={nativeRef} data-glide-native className="glide-select__native" aria-hidden="true" tabIndex={-1} required={required} disabled={disabled} value={current} onChange={() => undefined} onInvalid={e => { e.preventDefault(); setNativeInvalid(true); triggerRef.current?.focus(); }}><option value="" />{current && <option value={current}>{currentOption ? textOf(currentOption) : current}</option>}</select>}
      {phase !== 'closed' ? createPortal(
        <div data-searchable={searchable || undefined} className={`glide-select glide-select--portal${className ? ` ${className}` : ''}`} style={{ ...variables, left: position.left, top: position.top, width: position.width }}>
        <div ref={menuRef} className="glide-select__menu" style={{ maxHeight: position.maxHeight }} data-state="open" data-side={side} data-align={align} aria-hidden={phase !== 'open'}>
          {searchable && <div className="glide-select__search"><input ref={searchRef} type="search" data-select-search aria-label={`搜索${ariaLabel || "选项"}`} aria-controls={`${id}-list`} aria-activedescendant={active !== null && items[active] ? `${id}-${active}` : undefined} placeholder={allowCustomValue ? "搜索或输入" : "输入关键词搜索"} maxLength={maxLength} value={query} onChange={e => { setQuery(e.target.value); setActive(0); }} onKeyDown={e => { if (e.nativeEvent.isComposing) return; if (['ArrowDown','ArrowUp','Enter','Escape','Tab'].includes(e.key)) { if (e.key === 'Escape' || e.key === 'Tab') { if (e.key === 'Escape') e.stopPropagation(); triggerRef.current?.focus(); } onTriggerKey(e); } }} /></div>}
          <div
            id={`${id}-list`}
            role="listbox"
            aria-label={ariaLabel || undefined}
            className="glide-select__list"
            data-live={active !== null ? '' : undefined}
            onPointerOver={onListOver}
            onPointerLeave={() => {
              if (!scrub.current && !rememberPosition) setActive(null);
            }}
            onPointerDown={searchable ? undefined : onListDown}
            onPointerMove={searchable ? undefined : onListMove}
            onPointerUp={searchable ? undefined : onListUp}
            onPointerCancel={searchable ? undefined : onListUp}
            onLostPointerCapture={searchable ? undefined : onListUp}
          >
            <span ref={pillRef} className="glide-select__pill" aria-hidden="true" />
            {items.map((it, i) => (
              <div
                key={it.value}
                id={`${id}-${i}`}
                role="option"
                aria-selected={i === selected}
                data-index={i}
                data-value={it.value}
                data-active={searchable && active === i || undefined}
                title={textOf(it)}
                className="glide-select__option"
                onPointerDown={searchable ? e => { if (e.pointerType !== 'touch') e.preventDefault(); } : undefined}
                onPointerUp={searchable ? e => { if (e.pointerType === 'touch') { e.preventDefault(); pick(i, false); } } : undefined}
                onClick={e => { if (searchable || e.detail === 0) pick(i, false); }}
              >
                <span className="glide-select__name">{it.label}</span>
                {showTags && it.tag ? <span className="glide-select__tag">{it.tag}</span> : null}
                <span className="glide-select__check" data-on={i === selected ? '' : undefined} aria-hidden="true">
                  <HugeiconsIcon icon={Tick02Icon} size={13} strokeWidth={2.5} />
                </span>
              </div>
            ))}
          </div>
          {searchable && !items.length && <p className="glide-select__empty" role="status">无匹配结果</p>}
        </div>
        </div>, portalRoot
      ) : null}
    </div>
  );
}
