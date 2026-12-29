// This function is serialized by chrome.scripting into the page's MAIN world.
// Keep it self-contained. No network, page text, or keyboard data is accessed.
function lattoFocusOverride(operation = 'state') {
  const key = Symbol.for('latto.focusOverride.v1');
  const existing = window[key];
  if (operation === 'state') {
    if (existing?.active && !existing.intact()) existing.restore();
    return {active: !!existing?.active};
  }
  if (operation === 'disable' || (operation === 'toggle' && existing?.active)) {
    existing?.restore();
    return {active: false};
  }
  if (!['enable', 'toggle'].includes(operation)) throw new Error('Unknown focus operation');
  if (existing?.active) return {active: true};

  const saved = [];
  const events = ['focus', 'blur', 'visibilitychange', 'webkitvisibilitychange'];
  const state = {active: false, restore, intact: () => saved.every(({owner, name, after}) =>
    same(Object.getOwnPropertyDescriptor(owner, name), after))};
  function same(a, b) {
    return a && b && a.value === b.value && a.get === b.get && a.set === b.set &&
      a.configurable === b.configurable && a.enumerable === b.enumerable && a.writable === b.writable;
  }
  function restore() {
    state.active = false;
    for (const name of events) window.removeEventListener(name, suppress, true);
    window.removeEventListener('pagehide', restore, true);
    for (const {owner, name, before, after} of saved.slice().reverse()) {
      // Do not overwrite a subsequent change made by the page or another extension.
      if (same(Object.getOwnPropertyDescriptor(owner, name), after))
        Object.defineProperty(owner, name, before);
    }
    if (window[key] === state) delete window[key];
  }
  function suppress(event) {
    // Element focus is needed for editors, forms, and normal keyboard navigation.
    if (state.active && (event.target === window || event.target === document))
      event.stopImmediatePropagation();
  }
  function patch(name, replacement, getter) {
    const owner = Document.prototype;
    const before = Object.getOwnPropertyDescriptor(owner, name);
    if (!before) return;
    if (!before.configurable) throw new Error(`This page prevents overriding ${name}`);
    const original = getter ? before.get : before.value;
    if (typeof original !== 'function') throw new Error(`Unsupported ${name} property`);
    const wrapper = function (...args) {
      return this === document && state.active ? replacement : Reflect.apply(original, this, args);
    };
    const after = {...before, [getter ? 'get' : 'value']: wrapper};
    Object.defineProperty(owner, name, after);
    saved.push({owner, name, before, after});
  }
  try {
    patch('hasFocus', true, false);
    patch('hidden', false, true);
    patch('visibilityState', 'visible', true);
    patch('webkitHidden', false, true);
    patch('webkitVisibilityState', 'visible', true);
    for (const name of events) window.addEventListener(name, suppress, true);
    window.addEventListener('pagehide', restore, true);
    Object.defineProperty(window, key, {value: state, configurable: true});
    state.active = true;
    if (!document.hasFocus() || document.hidden || document.visibilityState !== 'visible')
      throw new Error('This page has conflicting focus overrides');
    return {active: true};
  } catch (error) {
    restore();
    throw error;
  }
}
