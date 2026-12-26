/**
 * Themed popup for native <select> controls on the web.
 *
 * The <select> elements themselves are untouched: same markup, classes, labels,
 * values, form/validation behaviour, React onChange, and Playwright selectOption.
 * Only the OS-drawn option popup is replaced (it ignores the app theme and looks
 * different per browser). Picking an item sets the real select's value and fires the
 * same `input` + `change` events a native pick would.
 *
 * Touch and pen use the native picker unless the portal opts in. Forced colors,
 * native dialogs, disabled or list-style selects, and data-native-select stay native.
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
    && !element.matches(':disabled')
    && !element.closest('dialog[open]')
    && !element.hasAttribute('data-native-select');
}

export function installSelectEnhancer(doc = document, { enhanceTouch = false } = {}) {
  const win = doc.defaultView;
  if (!win) return () => {};
  let state = null;
  let lastPointerType = 'mouse';
  const forcedColors = win.matchMedia?.('(forced-colors: active)');
  const canEnhance = (select) => !forcedColors?.matches && isEnhanceableSelect(select, win);

  const optionDisabled = (option) => option.disabled
    || (option.parentElement?.tagName === 'OPTGROUP' && option.parentElement.disabled);

  function setActive(index, { scroll = true } = {}) {
    if (!state) return;
    state.items.forEach((item, i) => item.el.toggleAttribute('data-active', i === index));
    state.active = index;
    const item = state.items[index];
    if (item) {
      state.select.setAttribute('aria-activedescendant', item.el.id);
      if (scroll) {
        const { menu } = state;
        const offset = item.el.getBoundingClientRect().top - menu.getBoundingClientRect().top - menu.clientTop;
        if (offset < 0) menu.scrollTop += offset;
        else if (offset + item.el.offsetHeight > menu.clientHeight) {
          menu.scrollTop += offset + item.el.offsetHeight - menu.clientHeight;
        }
      }
    }
  }

  function step(from, delta) {
    if (!state) return from;
    const { items } = state;
    const direction = Math.sign(delta);
    let active = from;
    let remaining = Math.abs(delta);
    for (let index = from + direction; index >= 0 && index < items.length; index += direction) {
      if (!items[index].disabled) {
        active = index;
        remaining -= 1;
        if (remaining === 0) break;
      }
    }
    return active;
  }

  function firstEnabled(fromEnd = false) {
    const list = fromEnd ? [...state.items].reverse() : state.items;
    const item = list.find((entry) => !entry.disabled);
    return item ? state.items.indexOf(item) : -1;
  }

  function position() {
    if (!state) return;
    const { select, menu } = state;
    if (!select.isConnected || !canEnhance(select)) { close(); return; }
    const rect = select.getBoundingClientRect();
    if (rect.bottom < 0 || rect.top > win.innerHeight) { close(); return; }
    const viewportWidth = doc.documentElement.clientWidth || win.innerWidth;
    menu.style.minWidth = `${Math.min(rect.width, viewportWidth - VIEWPORT_MARGIN * 2)}px`;
    const borderHeight = menu.offsetHeight - menu.clientHeight;
    const naturalHeight = Math.min(menu.scrollHeight + borderHeight, MAX_HEIGHT);
    const below = win.innerHeight - rect.bottom - GAP - VIEWPORT_MARGIN;
    const above = rect.top - GAP - VIEWPORT_MARGIN;
    const openUp = below < naturalHeight && above > below;
    const room = Math.max(0, Math.min(MAX_HEIGHT, openUp ? above : below));
    if (room === 0) { close(); return; }
    menu.style.maxHeight = `${room}px`;
    const height = Math.min(naturalHeight, room);
    menu.style.top = `${openUp ? rect.top - GAP - height : rect.bottom + GAP}px`;
    const width = menu.offsetWidth || rect.width;
    const maxLeft = viewportWidth - VIEWPORT_MARGIN - width;
    menu.style.left = `${Math.max(VIEWPORT_MARGIN, Math.min(rect.left, maxLeft))}px`;
    menu.dataset.placement = openUp ? 'top' : 'bottom';
  }

  function choose(index) {
    if (!state) return;
    const item = state.items[index];
    if (!item || item.disabled) return;
    const { select } = state;
    close();
    if (!canEnhance(select) || item.option.closest('select') !== select) return;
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

  function open(select, directInput = false) {
    close();
    const { menu, items } = buildMenu(select);
    if (!items.length) return false;
    menu.toggleAttribute('data-direct-input', directInput);
    const previous = Object.fromEntries(MANAGED_ATTRS.map((name) => [name, select.getAttribute(name)]));
    state = { select, menu, items, active: -1, previous, typed: '', typedAt: 0 };
    // Mount outside the scroll pane while keeping the popup in the modal's accessibility tree.
    const host = select.closest('[data-select-menu-host]') || doc.body;
    host.appendChild(menu);
    select.setAttribute('aria-expanded', 'true');
    select.setAttribute('aria-controls', menu.id);
    select.dataset.selectOpen = 'true';
    position();
    if (!state) return false;
    const selectedIndex = items.findIndex((item) => item.option.index === select.selectedIndex);
    setActive(selectedIndex >= 0 && !items[selectedIndex].disabled ? selectedIndex : firstEnabled());
    if (win.IntersectionObserver) {
      state.visibility = new win.IntersectionObserver(([entry]) => {
        if (!entry.isIntersecting && state?.menu === menu) close();
      });
      state.visibility.observe(select);
    }
    state.optionsObserver = new win.MutationObserver(close);
    state.optionsObserver.observe(select, {
      subtree: true, childList: true, characterData: true, attributes: true,
      attributeFilter: ['disabled', 'hidden', 'label', 'selected', 'value'],
    });
    return true;
  }

  function close() {
    if (!state) return;
    const { select, menu, previous, visibility, optionsObserver } = state;
    state = null;
    visibility?.disconnect();
    optionsObserver?.disconnect();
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
  const onPointerDown = (event) => {
    lastPointerType = event.pointerType || 'mouse';
    if (state && lastPointerType !== 'mouse' && !state.menu.contains(event.target)
      && (!enhanceTouch || event.target.closest?.('select') !== state.select)) close();
  };

  const onMouseDown = (event) => {
    if (state?.menu.contains(event.target)) return;
    const select = event.target?.closest?.('select');
    if (state && select !== state.select) close();
    if (!select || event.button !== 0 || !canEnhance(select)) return;
    if (lastPointerType !== 'mouse') {
      // A tap can synthesize mousedown before click. Suppress the native
      // picker there, but leave the touch gesture itself free to scroll.
      if (enhanceTouch) event.preventDefault();
      return;
    }
    if (state?.select === select) { event.preventDefault(); close(); return; }
    select.focus({ preventScroll: true });
    if (open(select)) event.preventDefault(); // suppress the OS popup
  };

  const onDirectClick = (event) => {
    const pointerType = event.pointerType || lastPointerType;
    if (event.detail === 0 || (pointerType !== 'touch' && pointerType !== 'pen')) return;
    const select = event.target?.closest?.('select');
    if (!canEnhance(select)) return;
    if (state?.select === select) {
      event.preventDefault();
      close();
      return;
    }
    select.focus({ preventScroll: true });
    if (open(select, true)) event.preventDefault();
  };

  const onKeyDown = (event) => {
    const select = event.target;
    if (!state) {
      // Keys that would open the native popup open ours instead. Plain arrows on a
      // closed select keep their native behaviour (they change the value directly).
      const opens = event.key === ' ' || event.key === 'F4'
        || ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && event.altKey);
      if (opens && canEnhance(select) && open(select)) {
        event.preventDefault();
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
  const onScroll = (event) => {
    if (state && (event.target === win || !state.menu.contains(event.target))) position();
  };
  const onChange = (event) => { if (state?.select === event.target) close(); };
  const onResize = () => position();
  const onWindowBlur = () => close();

  doc.addEventListener('pointerdown', onPointerDown, true);
  doc.addEventListener('mousedown', onMouseDown, true);
  if (enhanceTouch) doc.addEventListener('click', onDirectClick, true);
  doc.addEventListener('keydown', onKeyDown, true);
  doc.addEventListener('focusout', onFocusOut, true);
  doc.addEventListener('change', onChange, true);
  win.addEventListener('scroll', onScroll, true);
  win.addEventListener('resize', onResize);
  win.addEventListener('blur', onWindowBlur);
  forcedColors?.addEventListener?.('change', close);

  return () => {
    close();
    doc.removeEventListener('pointerdown', onPointerDown, true);
    doc.removeEventListener('mousedown', onMouseDown, true);
    if (enhanceTouch) doc.removeEventListener('click', onDirectClick, true);
    doc.removeEventListener('keydown', onKeyDown, true);
    doc.removeEventListener('focusout', onFocusOut, true);
    doc.removeEventListener('change', onChange, true);
    win.removeEventListener('scroll', onScroll, true);
    win.removeEventListener('resize', onResize);
    win.removeEventListener('blur', onWindowBlur);
    forcedColors?.removeEventListener?.('change', close);
  };
}
