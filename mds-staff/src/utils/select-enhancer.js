/**
 * Themed popup for every native <select> in the staff app — UI only.
 *
 * The <select> elements themselves are untouched: same markup, classes, labels,
 * values, form/validation behaviour, React onChange, and Playwright selectOption.
 * Only the OS-drawn option popup is replaced (it ignores the app theme and looks
 * different per browser). Picking an item sets the real select's value and fires the
 * same `input` + `change` events a native pick would.
 *
 * Skipped (native popup kept): `multiple` / `size > 1` selects, disabled selects,
 * touch/pen input (the mobile OS picker is the better UX there), and any select
 * with the `data-native-select` attribute.
 */

const CHECK_ICON = '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
const GAP = 4;
const VIEWPORT_MARGIN = 8;
const MAX_HEIGHT = 320;
const TYPEAHEAD_RESET_MS = 600;
const MANAGED_ATTRS = ['aria-expanded', 'aria-controls', 'aria-activedescendant'];

let menuCounter = 0;

export function isEnhanceableSelect(element, win = window) {
  return Boolean(element)
    && element instanceof win.HTMLSelectElement
    && !element.multiple
    && !(element.size > 1)
    && !element.disabled
    && !element.hasAttribute('data-native-select');
}

export function installSelectEnhancer(doc = document) {
  const win = doc.defaultView;
  if (!win) return () => {};
  let state = null;
  let lastPointerType = 'mouse';

  const optionDisabled = (option) => option.disabled
    || (option.parentElement?.tagName === 'OPTGROUP' && option.parentElement.disabled);

  function setActive(index, { scroll = true } = {}) {
    if (!state) return;
    state.items.forEach((item, i) => item.el.toggleAttribute('data-active', i === index));
    state.active = index;
    const item = state.items[index];
    if (item) {
      state.select.setAttribute('aria-activedescendant', item.el.id);
      if (scroll) item.el.scrollIntoView?.({ block: 'nearest' });
    }
  }

  function step(from, delta) {
    if (!state) return from;
    const { items } = state;
    let index = from;
    for (let moved = 0; moved < items.length; moved += 1) {
      const next = index + delta;
      if (next < 0 || next >= items.length) break;
      index = next;
      if (!items[index].disabled) return index;
    }
    return items[from] && !items[from].disabled ? from : index;
  }

  function firstEnabled(fromEnd = false) {
    const list = fromEnd ? [...state.items].reverse() : state.items;
    const item = list.find((entry) => !entry.disabled);
    return item ? state.items.indexOf(item) : -1;
  }

  function position() {
    if (!state) return;
    const { select, menu } = state;
    if (!select.isConnected) { close(); return; }
    const rect = select.getBoundingClientRect();
    if (rect.bottom < 0 || rect.top > win.innerHeight) { close(); return; }
    menu.style.minWidth = `${rect.width}px`;
    menu.style.maxHeight = '';
    const naturalHeight = Math.min(menu.scrollHeight, MAX_HEIGHT);
    const below = win.innerHeight - rect.bottom - GAP - VIEWPORT_MARGIN;
    const above = rect.top - GAP - VIEWPORT_MARGIN;
    const openUp = below < naturalHeight && above > below;
    const room = Math.max(120, Math.min(MAX_HEIGHT, openUp ? above : below));
    menu.style.maxHeight = `${room}px`;
    const height = Math.min(naturalHeight, room);
    menu.style.top = `${openUp ? rect.top - GAP - height : rect.bottom + GAP}px`;
    const width = menu.offsetWidth || rect.width;
    const maxLeft = win.innerWidth - VIEWPORT_MARGIN - width;
    menu.style.left = `${Math.max(VIEWPORT_MARGIN, Math.min(rect.left, maxLeft))}px`;
    menu.dataset.placement = openUp ? 'top' : 'bottom';
  }

  function choose(index) {
    if (!state) return;
    const item = state.items[index];
    if (!item || item.disabled) return;
    const { select } = state;
    close();
    if (select.selectedIndex !== item.option.index) {
      select.selectedIndex = item.option.index;
      select.dispatchEvent(new win.Event('input', { bubbles: true }));
      select.dispatchEvent(new win.Event('change', { bubbles: true }));
    }
    select.focus({ preventScroll: true });
  }

  function buildMenu(select) {
    const menuId = `app-select-menu-${++menuCounter}`;
    const menu = doc.createElement('div');
    menu.id = menuId;
    menu.className = 'app-select-menu';
    menu.setAttribute('role', 'listbox');
    // Deliberately unlabeled: the select points at it via aria-controls, and copying the
    // select's label would make label-based lookups (getByLabel('Scope')) ambiguous.
    menu.style.fontSize = win.getComputedStyle(select).fontSize;

    const items = [];
    let currentGroup = null;
    Array.from(select.options).forEach((option) => {
      if (option.hidden) return;
      const group = option.parentElement?.tagName === 'OPTGROUP' ? option.parentElement : null;
      if (group && group !== currentGroup) {
        const header = doc.createElement('div');
        header.className = 'app-select-group';
        header.setAttribute('role', 'presentation');
        header.textContent = group.label;
        menu.appendChild(header);
      }
      currentGroup = group;
      const el = doc.createElement('div');
      el.id = `${menuId}-option-${items.length}`;
      el.className = 'app-select-option';
      el.setAttribute('role', 'option');
      const selected = option.index === select.selectedIndex;
      const disabled = optionDisabled(option);
      el.setAttribute('aria-selected', String(selected));
      if (disabled) el.setAttribute('aria-disabled', 'true');
      if (group) el.dataset.grouped = 'true';
      const text = doc.createElement('span');
      text.textContent = option.label || option.text;
      el.appendChild(text);
      if (selected) el.insertAdjacentHTML('beforeend', CHECK_ICON);
      el.dataset.index = String(items.length);
      menu.appendChild(el);
      items.push({ el, option, disabled, text: (option.label || option.text).trim().toLocaleLowerCase() });
    });

    // Keep focus on the <select> and keep menu clicks from reaching "click outside"
    // handlers of the surrounding modal/popover.
    const stop = (event) => event.stopPropagation();
    menu.addEventListener('mousedown', (event) => { event.preventDefault(); event.stopPropagation(); });
    ['pointerdown', 'pointerup', 'mouseup', 'touchstart', 'touchend'].forEach((type) => menu.addEventListener(type, stop));
    menu.addEventListener('click', (event) => {
      event.stopPropagation();
      const target = event.target.closest?.('.app-select-option');
      if (target) choose(Number(target.dataset.index));
    });
    menu.addEventListener('mousemove', (event) => {
      const target = event.target.closest?.('.app-select-option');
      if (!target || !state) return;
      const index = Number(target.dataset.index);
      if (index !== state.active && !state.items[index].disabled) setActive(index, { scroll: false });
    });
    return { menu, items };
  }

  function open(select) {
    close();
    const { menu, items } = buildMenu(select);
    if (!items.length) return;
    const previous = Object.fromEntries(MANAGED_ATTRS.map((name) => [name, select.getAttribute(name)]));
    state = { select, menu, items, active: -1, previous, typed: '', typedAt: 0 };
    doc.body.appendChild(menu);
    select.setAttribute('aria-expanded', 'true');
    select.setAttribute('aria-controls', menu.id);
    select.dataset.selectOpen = 'true';
    position();
    const selectedIndex = items.findIndex((item) => item.option.index === select.selectedIndex);
    setActive(selectedIndex >= 0 && !items[selectedIndex].disabled ? selectedIndex : firstEnabled());
  }

  function close() {
    if (!state) return;
    const { select, menu, previous } = state;
    state = null;
    menu.remove();
    delete select.dataset.selectOpen;
    MANAGED_ATTRS.forEach((name) => {
      if (previous[name] === null) select.removeAttribute(name);
      else select.setAttribute(name, previous[name]);
    });
  }

  function typeahead(key) {
    const now = Date.now();
    state.typed = now - state.typedAt > TYPEAHEAD_RESET_MS ? key : state.typed + key;
    state.typedAt = now;
    const term = state.typed.toLocaleLowerCase();
    const count = state.items.length;
    const start = state.typed.length === 1 ? state.active + 1 : state.active;
    for (let offset = 0; offset < count; offset += 1) {
      const index = (start + offset + count) % count;
      const item = state.items[index];
      if (!item.disabled && item.text.startsWith(term)) { setActive(index); return; }
    }
  }

  // ── Document listeners ──────────────────────────────────────────────────
  const onPointerDown = (event) => { lastPointerType = event.pointerType || 'mouse'; };

  const onMouseDown = (event) => {
    if (state?.menu.contains(event.target)) return;
    const select = event.target?.closest?.('select');
    if (state && select !== state.select) close();
    if (!select || event.button !== 0 || lastPointerType !== 'mouse' || !isEnhanceableSelect(select, win)) return;
    event.preventDefault(); // suppress the OS popup
    if (state?.select === select) { close(); select.focus({ preventScroll: true }); return; }
    select.focus({ preventScroll: true });
    open(select);
  };

  const onKeyDown = (event) => {
    const select = event.target;
    if (!state) {
      // Keys that would open the native popup open ours instead. Plain arrows on a
      // closed select keep their native behaviour (they change the value directly).
      const opens = event.key === ' ' || event.key === 'F4'
        || ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && event.altKey);
      if (opens && isEnhanceableSelect(select, win)) {
        event.preventDefault();
        open(select);
      }
      return;
    }
    if (select !== state.select) return;
    const { active } = state;
    const handlers = {
      ArrowDown: () => setActive(step(active, 1)),
      ArrowUp: () => (event.altKey ? choose(active) : setActive(step(active, -1))),
      PageDown: () => setActive(step(active, Math.min(10, state.items.length))),
      PageUp: () => setActive(step(active, -Math.min(10, state.items.length))),
      Home: () => setActive(firstEnabled()),
      End: () => setActive(firstEnabled(true)),
      Enter: () => choose(active),
      ' ': () => (state.typed && Date.now() - state.typedAt < TYPEAHEAD_RESET_MS ? typeahead(' ') : choose(active)),
      Escape: () => close(),
      F4: () => close(),
    };
    if (event.key === 'Tab') { close(); return; }
    if (handlers[event.key]) {
      event.preventDefault();
      event.stopPropagation(); // e.g. Esc closes the menu, not the surrounding modal
      handlers[event.key]();
      return;
    }
    if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      event.stopPropagation();
      typeahead(event.key);
    }
  };

  const onFocusOut = (event) => { if (state && event.target === state.select) close(); };
  const onScroll = (event) => { if (state && !state.menu.contains(event.target)) position(); };
  const onResize = () => position();
  const onWindowBlur = () => close();

  doc.addEventListener('pointerdown', onPointerDown, true);
  doc.addEventListener('mousedown', onMouseDown, true);
  doc.addEventListener('keydown', onKeyDown, true);
  doc.addEventListener('focusout', onFocusOut, true);
  win.addEventListener('scroll', onScroll, true);
  win.addEventListener('resize', onResize);
  win.addEventListener('blur', onWindowBlur);

  return () => {
    close();
    doc.removeEventListener('pointerdown', onPointerDown, true);
    doc.removeEventListener('mousedown', onMouseDown, true);
    doc.removeEventListener('keydown', onKeyDown, true);
    doc.removeEventListener('focusout', onFocusOut, true);
    win.removeEventListener('scroll', onScroll, true);
    win.removeEventListener('resize', onResize);
    win.removeEventListener('blur', onWindowBlur);
  };
}
