const horizontalSlop = 8;
const cancelOutsideY = 38;

/** Move only the highlight during a drag; commit through the existing tab button. */
export function bindMobileNavGesture(nav: HTMLElement): void {
  const tabs = Array.from(nav.querySelectorAll<HTMLButtonElement>('.mobile-nav-item'));
  type Gesture = { id: number; x: number; y: number; selected: number; dragging: boolean };
  let gesture: Gesture | null = null;
  let suppressClick = false;

  function clear(): void {
    const previous = gesture;
    gesture = null;
    nav.removeAttribute('data-nav-dragging');
    nav.style.removeProperty('--nav-drag-index');
    if (previous && nav.hasPointerCapture(previous.id)) nav.releasePointerCapture(previous.id);
  }

  function dragIndex(event: PointerEvent): number | null {
    const bounds = nav.getBoundingClientRect();
    const firstTab = tabs[0]?.getBoundingClientRect();
    if (!firstTab?.width || event.clientY < bounds.top - cancelOutsideY || event.clientY > bounds.bottom + cancelOutsideY) return null;
    return Math.min(tabs.length - 1, Math.max(0, (event.clientX - firstTab.left) / firstTab.width - 0.5));
  }

  nav.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return;
    suppressClick = false;
    const target = event.target instanceof Element ? event.target.closest('button') : null;
    const start = tabs.findIndex(tab => tab === target);
    if (start < 0) return;
    gesture = { id: event.pointerId, x: event.clientX, y: event.clientY,
      selected: tabs.findIndex(tab => tab.getAttribute('aria-current') === 'page'), dragging: false };
  });
  nav.addEventListener('pointermove', event => {
    const press = gesture;
    if (!press || event.pointerId !== press.id) return;
    if (!press.dragging) {
      const dx = Math.abs(event.clientX - press.x), dy = Math.abs(event.clientY - press.y);
      if (dy > horizontalSlop && dy > dx) { clear(); return; }
      if (dx < horizontalSlop || dx <= dy) return;
      press.dragging = true;
      suppressClick = true;
      nav.setPointerCapture(event.pointerId);
    }
    const index = dragIndex(event);
    if (index === null) { clear(); return; }
    nav.style.setProperty('--nav-drag-index', String(index));
    nav.setAttribute('data-nav-dragging', '');
  });
  nav.addEventListener('pointerup', event => {
    const press = gesture;
    if (!press || event.pointerId !== press.id) return;
    const index = press.dragging ? dragIndex(event) : null;
    clear();
    if (index === null) return;
    // A route update outside the gesture invalidates the pending selection.
    if (tabs.findIndex(tab => tab.getAttribute('aria-current') === 'page') !== press.selected) return;
    const target = Math.round(index);
    if (target !== press.selected) tabs[target]?.click();
  });
  nav.addEventListener('pointercancel', event => { if (gesture?.id === event.pointerId) clear(); });
  nav.addEventListener('lostpointercapture', event => {
    if (event.target === nav && gesture?.id === event.pointerId) clear();
  });
  nav.addEventListener('pointerleave', event => { if (gesture?.id === event.pointerId && !gesture.dragging) clear(); });
  nav.addEventListener('click', event => {
    // Ignore the browser-generated pointer click after a drag, not keyboard/AT
    // activation or the single programmatic click used to commit a tab.
    if (!suppressClick || !event.isTrusted || event.detail === 0) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    suppressClick = false;
  }, true);
}
