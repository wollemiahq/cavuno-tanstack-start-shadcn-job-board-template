(() => {
  const form = document.currentScript.closest('form');
  const controller = new AbortController();
  const state = (form.earlySearch = { controller });
  state.restore = (input) => {
    const previous = state.focus;
    if (!previous || previous.dataset.searchField !== input.dataset.searchField)
      return;
    const { selectionStart, selectionEnd } = previous;
    input.focus({ preventScroll: true });
    input.setSelectionRange(selectionStart, selectionEnd);
  };
  const listen = (type, fn) =>
    form.addEventListener(type, fn, { signal: controller.signal });
  listen('input', ({ target }) => {
    const field = target.dataset.searchField;
    if (!field) return;
    state[field] = target.value;
    state.submit = false;
  });
  listen('focusin', ({ target }) => {
    state.focus = target;
  });
  listen('focusout', ({ target }) => {
    // Removal by Suspense fires blur too. Only forget a deliberate blur.
    queueMicrotask(() => {
      if (target.isConnected && state.focus === target) state.focus = null;
    });
  });
  listen('submit', (event) => {
    event.preventDefault();
    state.submit = true;
  });
})();
