import { el } from '../../ui/elements.ts';
import { serviceButton } from './cards.ts';
import type { Service } from '../../shared/catalog.ts';

/** Owns the mounted result window, keyboard focus and pending scroll/resize frame. */
export function createVirtualGrid(serviceEmptyState: () => HTMLElement) {
  // Only one page is mounted. Drop this reference on every full render (including account changes).
  let virtualDirectory: { grid: HTMLElement; rows: readonly Service[] } | null = null;
  function setVirtualResults(grid: HTMLElement, rows: readonly Service[]): void {
    const focused = grid.querySelector<HTMLButtonElement>('[data-catalog-item]:focus');
    if (focused) {
      const index = Number(focused.dataset.resultIndex);
      // An unfocused touch filter can leave focus on a card whose position now names another service.
      if (virtualDirectory?.rows[index] !== rows[index]) focused.remove();
    }
    virtualDirectory = { grid, rows };
    delete grid.dataset.windowKey;
    grid.setAttribute('aria-label', `校园服务目录，共 ${rows.length} 项。方向键可浏览，Home 和 End 可跳转。`);
    if (!rows.length) grid.replaceChildren(serviceEmptyState());
  }
  function renderServiceWindow(grid: HTMLElement, rows: readonly Service[]): void {
    const total = rows.length;
    if (!total) return;
    const columns = window.innerWidth <= 560 ? 1 : window.innerWidth <= 1140 ? 2 : 3;
    const style = getComputedStyle(grid), gap = parseFloat(style.rowGap) || 0, pitch = parseFloat(style.getPropertyValue('--virtual-item-height')) + gap;
    const gridTop = grid.getBoundingClientRect().top + window.scrollY;
    const overscan = 3, totalRows = Math.ceil(total / columns);
    const firstVisible = Math.max(0, Math.floor((window.scrollY - gridTop) / pitch));
    const firstRow = Math.min(totalRows - 1, Math.max(0, firstVisible - overscan));
    const lastRow = Math.min(totalRows, firstRow + Math.ceil(window.innerHeight / pitch) + overscan * 2);
    const windowKey = `${columns}:${firstRow}:${lastRow}`;
    if (grid.dataset.windowKey === windowKey) return;
    grid.dataset.windowKey = windowKey;
    const focused = grid.querySelector<HTMLButtonElement>('[data-catalog-item]:focus');
    const focusedIndex = focused ? Number(focused.dataset.resultIndex) : -1;
    const children: HTMLElement[] = [];
    const spacer = (height: number): HTMLElement => {
      const node = el('div', 'service-window-spacer'); node.style.height = `${Math.max(0, height)}px`; node.setAttribute('aria-hidden', 'true'); return node;
    };
    if (firstRow) children.push(spacer(firstRow * pitch - gap));
    const begin = firstRow * columns, end = Math.min(total, lastRow * columns);
    for (let index = begin; index < end; index++) {
      const item = index === focusedIndex ? focused! : serviceButton(rows[index]!);
      item.dataset.resultIndex = String(index); item.setAttribute('role', 'listitem');
      item.setAttribute('aria-setsize', String(total)); item.setAttribute('aria-posinset', String(index + 1));
      item.style.removeProperty('position'); item.style.removeProperty('inset-block-start'); item.style.removeProperty('inset-inline-start'); item.style.removeProperty('width');
      children.push(item);
    }
    if (lastRow < totalRows) children.push(spacer((totalRows - lastRow) * pitch - gap));
    if (focused && (focusedIndex < begin || focusedIndex >= end)) {
      const row = Math.floor(focusedIndex / columns), column = focusedIndex % columns;
      focused.style.position = 'absolute'; focused.style.insetBlockStart = `${row * pitch}px`;
      focused.style.insetInlineStart = `calc(${column * 100 / columns}% + ${column ? gap / 2 : 0}px)`;
      focused.style.width = `calc(${100 / columns}% - ${gap}px)`;
      children.push(focused);
    }
    grid.replaceChildren(...children);
    if (focused?.isConnected && focusedIndex >= 0) focused.focus({ preventScroll: true });
  }
  function focusVirtualService(index: number, grid: HTMLElement, rows: readonly Service[]): void {
    if (index < 0 || index >= rows.length) return;
    const columns = window.innerWidth <= 560 ? 1 : window.innerWidth <= 1140 ? 2 : 3;
    const row = Math.floor(index / columns), gap = parseFloat(getComputedStyle(grid).rowGap) || 0;
    const pitch = parseFloat(getComputedStyle(grid).getPropertyValue('--virtual-item-height')) + gap;
    const top = grid.getBoundingClientRect().top + window.scrollY + row * pitch;
    const bottom = top + pitch;
    if (top < window.scrollY) window.scrollTo({ top, behavior: 'instant' });
    else if (bottom > window.scrollY + window.innerHeight) window.scrollTo({ top: bottom - window.innerHeight, behavior: 'instant' });
    renderServiceWindow(grid, rows);
    grid.querySelector<HTMLButtonElement>(`[data-result-index="${index}"]`)?.focus({ preventScroll: true });
  }

  let serviceWindowRefreshPending = false;
  function refreshServiceViewport(): void {
    if (virtualDirectory) renderServiceWindow(virtualDirectory.grid, virtualDirectory.rows);
  }
  function scheduleServiceWindowRefresh(): void {
    // Scroll and resize only change which rows are on-screen, never the search result set.
    if (!virtualDirectory?.rows.length || serviceWindowRefreshPending) return;
    serviceWindowRefreshPending = true;
    requestAnimationFrame(() => { serviceWindowRefreshPending = false; refreshServiceViewport(); });
  }

  function onKeyDown(event: KeyboardEvent): void {
    if (!(event.target instanceof HTMLButtonElement) || !event.target.matches('.virtual-service-grid [data-catalog-item][data-result-index]')) return;
    const grid = event.target.closest<HTMLElement>('.virtual-service-grid');
    if (!grid || !virtualDirectory || grid !== virtualDirectory.grid) return;
    const rows = virtualDirectory.rows, columns = window.innerWidth <= 560 ? 1 : window.innerWidth <= 1140 ? 2 : 3;
    const current = Number(event.target.dataset.resultIndex);
    const tabTarget = event.key === 'Tab' ? current + (event.shiftKey ? -1 : 1) : -1;
    if (tabTarget >= 0 && tabTarget < rows.length) { event.preventDefault(); focusVirtualService(tabTarget, grid, rows); return; }
    const next = event.key === 'ArrowRight' ? current + 1
      : event.key === 'ArrowLeft' ? current - 1
        : event.key === 'ArrowDown' ? current + columns
          : event.key === 'ArrowUp' ? current - columns
            : event.key === 'Home' ? 0 : event.key === 'End' ? rows.length - 1 : current;
    if (next === current || next < 0 || next >= rows.length) return;
    event.preventDefault(); focusVirtualService(next, grid, rows);
  }
  return {
    reset() { virtualDirectory = null; },
    owns(grid: HTMLElement) { return virtualDirectory?.grid === grid; },
    setVirtualResults, renderServiceWindow, refreshServiceViewport, scheduleServiceWindowRefresh, onKeyDown,
  };
}
