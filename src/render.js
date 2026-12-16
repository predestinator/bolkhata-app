// Draws a screen spec. Every string from the spec is text, never HTML. The buttons are ours.

const rupee = (n) => {
  if (n == null || !Number.isFinite(Number(n))) return '—';
  const v = Number(n);
  const abs = Math.abs(v);
  const [a, b] = (abs % 1 ? abs.toFixed(2) : String(Math.round(abs))).split('.');
  const head = a.length > 3 ? a.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + a.slice(-3) : a;
  return (v < 0 ? '−' : '') + '₹' + head + (b ? '.' + b : '');
};
const qtyText = (row) => {
  if (row.qty == null) return '';
  const q = row.qty % 1 ? String(row.qty) : String(row.qty);
  return row.unit ? `${q} ${row.unit}` : q;
};
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};
const round = (n) => Math.round(n * 100) / 100;
const sumOf = (rows) => {
  const nums = rows.filter((r) => r.mark !== 'paid').map((r) => r.amount).filter((n) => typeof n === 'number');
  return nums.length ? round(nums.reduce((a, b) => a + b, 0)) : null;
};

function head(spec) {
  const h = el('header', 'mast');
  const shop = el('p', 'shop', spec.labels?.shop || 'BolKhata');
  if (spec.demo) shop.append(el('span', 'demo', spec.labels?.demo || 'Demo'));
  h.append(shop);
  h.append(el('h1', 'title', spec.title || ''));
  if (spec.subtitle) h.append(el('p', 'sub', spec.subtitle));
  return h;
}

function totalBar(spec, label) {
  if (spec.total == null) return null;
  const bar = el('div', 'totalbar');
  bar.append(el('span', 'total-l', label || spec.labels?.total || ''));
  bar.append(el('b', 'total-n', rupee(spec.total)));
  return bar;
}

function bill(spec) {
  const sheet = el('article', 'sheet bill');
  sheet.append(head(spec));
  const list = el('div', 'lines');
  spec.rows.forEach((row, i) => {
    const line = el('div', 'line');
    line.dataset.i = String(i);
    const top = el('div', 'line-top');
    top.append(el('b', 'line-name', row.name));
    top.append(el('b', 'line-amt', rupee(row.amount)));
    line.append(top);
    const meta = el('div', 'line-meta');
    if (row.rate != null && row.qty != null) meta.append(el('span', 'rate', `${rupee(row.rate)} × ${qtyText(row)}`));
    else if (row.amount == null) meta.append(el('span', 'rate', spec.labels?.unpriced || ''));
    const steps = el('span', 'steps');
    const minus = el('button', 'step', '–'); minus.type = 'button'; minus.dataset.step = 'dec'; minus.setAttribute('aria-label', '–');
    const plus = el('button', 'step', '+'); plus.type = 'button'; plus.dataset.step = 'inc'; plus.setAttribute('aria-label', '+');
    const q = el('span', 'q', qtyText(row) || '1');
    steps.append(minus, q, plus);
    meta.append(steps);
    line.append(meta);
    list.append(line);
  });
  sheet.append(list);
  const bar = totalBar(spec, spec.labels?.total);
  if (bar) sheet.append(bar);
  if (spec.empty) sheet.append(el('p', 'empty', spec.empty));
  return sheet;
}

function people(spec) {
  const sheet = el('article', `sheet people ${spec.screen}`);
  sheet.append(head(spec));
  const list = el('ol', 'names');
  spec.rows.forEach((row, i) => {
    const li = el('li', row.mark === 'paid' ? 'name paid' : 'name');
    li.dataset.i = String(i);
    const btn = el('button', 'name-btn');
    btn.type = 'button';
    const who = el('span', 'who', row.name);
    const amt = el('span', 'amt', row.mark === 'paid' ? (spec.labels?.paid || '') : rupee(row.amount));
    btn.append(who, amt);
    li.append(btn);
    list.append(li);
  });
  sheet.append(list);
  const bar = totalBar(spec, spec.screen === 'udhaar' ? spec.labels?.due : spec.labels?.total);
  if (bar) sheet.append(bar);
  if (!spec.rows.length) sheet.append(el('p', 'empty', spec.empty || ''));
  return sheet;
}

function stock(spec) {
  const sheet = el('article', 'sheet stock');
  sheet.append(head(spec));
  const table = el('div', 'stock-rows');
  spec.rows.forEach((row, i) => {
    const btn = el('button', row.low ? 'stock-row low' : 'stock-row');
    btn.type = 'button';
    btn.dataset.i = String(i);
    btn.append(el('span', 'who', row.name));
    btn.append(el('span', 'q', qtyText(row) || '—'));
    if (row.low) btn.append(el('span', 'tag', spec.labels?.low || 'Low'));
    table.append(btn);
  });
  sheet.append(table);
  if (!spec.rows.length) sheet.append(el('p', 'empty', spec.empty || ''));
  return sheet;
}

function chart(spec) {
  const sheet = el('article', 'sheet chart');
  sheet.append(head(spec));
  const points = spec.points || [];
  if (!points.length) { sheet.append(el('p', 'empty', spec.empty || '')); return sheet; }
  const max = Math.max(...points.map((p) => p.value), 1);
  const wrap = el('div', 'chart-wrap');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 320 180');
  svg.setAttribute('class', 'chart-svg');
  svg.setAttribute('role', 'img');
  const w = 320, h = 150, pad = 8;
  const gap = 10;
  const bw = (w - pad * 2 - gap * (points.length - 1)) / points.length;
  if (spec.chart === 'line') {
    const d = points.map((p, i) => {
      const x = pad + i * ((w - pad * 2) / Math.max(1, points.length - 1));
      const y = 16 + (1 - p.value / max) * (h - 28);
      return `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`;
    }).join(' ');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', d);
    path.setAttribute('class', 'chart-line');
    svg.append(path);
  } else {
    points.forEach((p, i) => {
      const bh = Math.max(4, (p.value / max) * (h - 28));
      const r = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      const x = pad + i * (bw + gap);
      r.setAttribute('x', x.toFixed(1));
      r.setAttribute('y', (h - bh).toFixed(1));
      r.setAttribute('width', bw.toFixed(1));
      r.setAttribute('height', bh.toFixed(1));
      r.setAttribute('rx', '5');
      r.setAttribute('class', p.value === max ? 'bar hot' : 'bar');
      r.dataset.i = String(i);
      svg.append(r);
    });
  }
  wrap.append(svg);
  const axis = el('div', 'axis');
  points.forEach((p, i) => {
    const b = el('button', 'tick', p.label);
    b.type = 'button';
    b.dataset.i = String(i);
    axis.append(b);
  });
  wrap.append(axis);
  const read = el('p', 'readout', `${points[points.length - 1].label}  ${rupee(points[points.length - 1].value)}`);
  read.dataset.readout = '1';
  wrap.append(read);
  sheet.append(wrap);
  const bar = totalBar(spec, spec.labels?.total);
  if (bar) sheet.append(bar);
  return sheet;
}

function form(spec) {
  const sheet = el('article', 'sheet form');
  sheet.append(head(spec));
  const f = el('div', 'fields');
  (spec.fields || []).forEach((field) => {
    const lab = el('label', 'field');
    lab.append(el('span', 'field-l', field.label));
    const input = document.createElement('input');
    input.className = 'field-in';
    input.name = field.id;
    input.value = field.value || '';
    input.inputMode = field.kind === 'number' ? 'decimal' : field.kind === 'tel' ? 'tel' : 'text';
    input.autocomplete = 'off';
    lab.append(input);
    f.append(lab);
  });
  sheet.append(f);
  sheet.append(actions(spec));
  return sheet;
}

function remind(spec) {
  const sheet = el('article', 'sheet remind');
  sheet.append(head(spec));
  const card = el('div', 'note-card');
  card.append(el('p', 'note-who', spec.note || spec.remind?.who || '—'));
  if (spec.remind?.amount != null) card.append(el('p', 'note-amt', rupee(spec.remind.amount)));
  if (spec.remind?.when) card.append(el('p', 'note-when', spec.remind.when));
  sheet.append(card);
  sheet.append(actions(spec));
  return sheet;
}

function note(spec) {
  const sheet = el('article', 'sheet note');
  sheet.append(head(spec));
  sheet.append(el('p', 'note-body', spec.note || spec.empty || ''));
  return sheet;
}

function confirm(spec) {
  const sheet = el('article', 'sheet confirm');
  sheet.append(head(spec));
  if (spec.note) sheet.append(el('p', 'note-body', spec.note));
  sheet.append(actions(spec));
  return sheet;
}

function totals(spec) {
  const sheet = el('article', 'sheet totals');
  sheet.append(head(spec));
  const grid = el('div', 'tiles');
  spec.rows.forEach((row) => {
    const tile = el('div', row.amount != null ? 'tile on' : 'tile');
    tile.append(el('span', 'tile-l', row.name));
    tile.append(el('b', 'tile-n', rupee(row.amount)));
    grid.append(tile);
  });
  sheet.append(grid);
  return sheet;
}

function actions(spec) {
  const row = el('div', 'actions');
  (spec.actions || []).forEach((a) => {
    const b = el('button', 'act', a.label);
    b.type = 'button';
    b.dataset.act = a.id;
    row.append(b);
  });
  return row;
}

function itemLine(spec, row, i) {
  const line = el('div', 'line');
  line.dataset.i = String(i);
  const top = el('div', 'line-top');
  top.append(el('b', 'line-name', row.name));
  top.append(el('b', 'line-amt', rupee(row.amount)));
  line.append(top);
  const meta = el('div', 'line-meta');
  if (row.rate != null && row.qty != null) meta.append(el('span', 'rate', `${rupee(row.rate)} × ${qtyText(row)}`));
  else if (row.qty != null) meta.append(el('span', 'rate', qtyText(row)));
  if (row.qty != null) {
    const steps = el('span', 'steps');
    const minus = el('button', 'step', '–'); minus.type = 'button'; minus.dataset.step = 'dec'; minus.setAttribute('aria-label', '–');
    const plus = el('button', 'step', '+'); plus.type = 'button'; plus.dataset.step = 'inc'; plus.setAttribute('aria-label', '+');
    steps.append(minus, el('span', 'qty', qtyText(row)), plus);
    meta.append(steps);
  }
  if (row.low) meta.append(el('span', 'low', spec.labels?.low || 'Low'));
  line.append(meta);
  return line;
}

function drawBlocks(spec) {
  const sheet = el('article', `sheet blocks ${spec.screen || ''}`);
  sheet.append(head(spec));
  const at = spec.act ? spec.act.at || 0 : 0;
  for (const block of spec.blocks || []) {
    if (spec.act && block.show > at) continue;
    sheet.append(blockNode(spec, block, at));
  }
  if (spec.actions?.length) sheet.append(actions(spec));
  return sheet;
}

function blockNode(spec, block, at) {
  if (block.k === 'steps') {
    const ol = el('ol', 'progress');
    (block.items || []).forEach((label, i) => {
      const li = el('li', i < at ? 'done' : i === at ? 'now' : '', label);
      ol.append(li);
    });
    return ol;
  }
  if (block.k === 'items' || block.k === 'cart') {
    const list = el('div', 'lines');
    (block.rows || []).forEach((row, i) => list.append(itemLine(spec, row, i)));
    return list;
  }
  if (block.k === 'list') {
    const list = el('div', 'people');
    (block.rows || []).forEach((row) => {
      const line = el('div', 'person');
      line.append(el('span', 'person-name', row.name));
      const extra = [row.meta || '', row.unit ? `${row.qty ?? ''} ${row.unit}`.trim() : '', row.rate != null ? rupee(row.rate) : ''].filter(Boolean).join(' · ');
      if (extra) line.append(el('span', 'rate', extra));
      line.append(el('b', 'person-amt', rupee(row.amount)));
      list.append(line);
    });
    return list;
  }
  if (block.k === 'sum') {
    const bar = el('div', 'totalbar');
    bar.append(el('span', 'total-l', block.label || spec.labels?.total || ''));
    bar.append(el('b', 'total-n', rupee(block.amount)));
    return bar;
  }
  if (block.k === 'chips') {
    const row = el('div', 'chips');
    (block.options || []).forEach((label, i) => {
      const b = el('button', i === 0 ? 'chip on' : 'chip', label);
      b.type = 'button';
      b.dataset.chip = label;
      row.append(b);
    });
    return row;
  }
  if (block.k === 'fields') {
    const box = el('div', 'fields');
    (block.fields || []).forEach((f) => {
      const field = el('label', 'field');
      field.append(el('span', 'field-l', f.label));
      field.append(el('b', 'field-v', f.value || '—'));
      box.append(field);
    });
    return box;
  }
  if (block.k === 'when') return el('p', 'when', block.label || '');
  if (block.k === 'address') {
    const card = el('div', 'address');
    card.append(el('p', 'address-k', block.title || ''));
    (block.lines || []).forEach((line) => card.append(el('p', 'address-l', line)));
    return card;
  }
  if (block.k === 'pay') {
    const card = el('div', 'paycard');
    card.append(el('p', 'pay-k', block.who || ''));
    card.append(el('b', 'pay-amt', rupee(block.amount)));
    if (block.vpa) card.append(el('p', 'pay-vpa', block.vpa));
    if (block.text) card.append(el('p', 'pay-hint', block.text));
    return card;
  }
  if (block.k === 'receipt') {
    const card = el('div', 'receipt');
    card.append(el('p', 'receipt-k', block.title || ''));
    (block.lines || []).forEach((line) => card.append(el('p', 'receipt-l', line)));
    card.append(el('b', 'receipt-amt', rupee(block.amount)));
    if (block.text) card.append(el('p', 'receipt-note', block.text));
    return card;
  }
  if (block.k === 'chart') {
    const wrap = el('div', 'chart');
    const points = block.points || [];
    const max = Math.max(...points.map((p) => p.value), 1);
    points.forEach((p, i) => {
      const col = el('button', 'tick');
      col.type = 'button';
      col.dataset.i = String(i);
      const bar = el('span', 'bar');
      bar.style.height = `${Math.max(8, Math.round((p.value / max) * 120))}px`;
      col.append(bar, el('span', 'tick-l', p.label));
      wrap.append(col);
    });
    return wrap;
  }
  if (block.k === 'confirm') return el('p', 'note-body', block.text || '');
  return el('div', 'block');
}

function draw(spec) {
  if (spec?.blocks?.length) return drawBlocks(spec);
  switch (spec?.screen) {
    case 'bill': return bill(spec);
    case 'udhaar':
    case 'list': return people(spec);
    case 'stock': return stock(spec);
    case 'chart': return chart(spec);
    case 'form': return form(spec);
    case 'remind': return remind(spec);
    case 'totals': return totals(spec);
    case 'confirm': return confirm(spec);
    default: return note(spec || { title: '', note: '' });
  }
}

/** Keeps one spec on `root` and wires the buttons. `show` replaces it. */
export function mount(root) {
  const state = { spec: null };
  const paint = () => {
    root.className = `stage tone-${state.spec?.tone || 'paper'}`;
    root.replaceChildren(state.spec ? draw(state.spec) : el('p', 'idle', ''));
  };
  root.addEventListener('click', (e) => {
    const spec = state.spec;
    if (!spec) return;
    const chip = e.target.closest('[data-chip]');
    if (chip) {
      chip.parentElement?.querySelectorAll('.chip').forEach((n) => n.classList.toggle('on', n === chip));
      return;
    }
    const step = e.target.closest('[data-step]');
    if (step && spec.rows?.length) {
      const i = Number(step.closest('[data-i]')?.dataset.i);
      const row = spec.rows[i];
      if (!row || row.qty == null) return;
      const next = Math.max(0, round((row.qty || 0) + (step.dataset.step === 'inc' ? 1 : -1)));
      row.qty = next;
      if (row.rate != null) row.amount = round(row.rate * next);
      spec.total = sumOf(spec.rows);
      for (const b of spec.blocks || []) if (b.k === 'sum' || b.k === 'pay' || b.k === 'receipt') b.amount = spec.total;
      if (spec.act) spec.act.amount = spec.total;
      paint();
      return;
    }
    const actBtn = e.target.closest('[data-act]');
    if (actBtn && (actBtn.dataset.act === 'pay' || actBtn.dataset.act === 'yes')) {
      root.dispatchEvent(new CustomEvent('confirm', { bubbles: true }));
      return;
    }
    if (actBtn) { actBtn.classList.toggle('done'); return; }
    const name = e.target.closest('.name-btn');
    if (name && (spec.screen === 'udhaar' || spec.screen === 'list')) {
      const i = Number(name.closest('[data-i]')?.dataset.i);
      const row = spec.rows[i];
      if (!row) return;
      row.mark = row.mark === 'paid' ? null : 'paid';
      spec.total = sumOf(spec.rows);
      paint();
      return;
    }
    const stockBtn = e.target.closest('.stock-row');
    if (stockBtn && spec.screen === 'stock') {
      const row = spec.rows[Number(stockBtn.dataset.i)];
      if (!row) return;
      row.low = !row.low;
      spec.tone = spec.rows.some((r) => r.low) ? 'alert' : 'paper';
      paint();
      return;
    }
    const tick = e.target.closest('.tick, .bar');
    if (tick && spec.screen === 'chart') {
      const p = spec.points[Number(tick.dataset.i)];
      const read = root.querySelector('[data-readout]');
      if (p && read) read.textContent = `${p.label}  ${rupee(p.value)}`;
      root.querySelectorAll('.tick').forEach((n) => n.classList.toggle('on', n === tick || n.dataset.i === tick.dataset.i));
      return;
    }
  });
  return {
    show(spec) { state.spec = spec; paint(); },
    get spec() { return state.spec; },
  };
}
