// One slide at a time: arrow keys, space, page keys, click (left third goes back), swipe, and #n in the URL.
// Without this file the slides simply stack and scroll; print always gets every slide (see @media print).
const slides = [...document.querySelectorAll('.slide')];
if (slides.length) {
  document.documentElement.classList.add('js');
  const count = document.createElement('p');
  count.className = 'count';
  count.setAttribute('aria-live', 'polite');
  document.body.append(count);
  let at = 0;
  const show = (n) => {
    at = Math.max(0, Math.min(slides.length - 1, n));
    slides.forEach((s, k) => s.classList.toggle('on', k === at));
    count.textContent = `${at + 1} / ${slides.length}`;
    if (location.hash !== `#${at + 1}`) history.replaceState(null, '', `#${at + 1}`);
  };
  const fromHash = () => { const n = parseInt(location.hash.slice(1), 10); return Number.isFinite(n) ? n - 1 : 0; };
  show(fromHash());
  addEventListener('hashchange', () => show(fromHash()));
  addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.target.closest?.('a, button, input, textarea')) return;
    const next = ['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'], prev = ['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'];
    if (next.includes(e.key)) show(at + 1);
    else if (prev.includes(e.key)) show(at - 1);
    else if (e.key === 'Home') show(0);
    else if (e.key === 'End') show(slides.length - 1);
    else return;
    e.preventDefault();
  });
  let down = null, swiped = false;
  addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; swiped = false; });
  addEventListener('pointerup', (e) => {
    if (!down) return;
    const dx = e.clientX - down.x, dy = e.clientY - down.y;
    down = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) { swiped = true; show(at + (dx < 0 ? 1 : -1)); }
  });
  addEventListener('click', (e) => {
    if (swiped || e.target.closest('a') || getSelection().toString()) return;
    show(at + (e.clientX < innerWidth / 3 ? -1 : 1));
  });
}
