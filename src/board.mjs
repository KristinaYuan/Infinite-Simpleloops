import { ON, OFF, UNKNOWN } from './solver.mjs';

function assignPathColors(paths, cellCount, previous) {
  const colors = new Int16Array(cellCount).fill(-1);
  const used = new Set();
  const uncolored = [];
  const assign = (path, color) => {
    used.add(color);
    for (const cell of path) colors[cell] = color;
  };

  // Preserve existing colors first. If a path splits, its longer part keeps the color.
  for (const path of [...paths].sort((a, b) => b.length - a.length)) {
    const overlap = new Map();
    for (const cell of path) {
      const color = previous?.[cell] ?? -1;
      if (color >= 0 && !used.has(color)) overlap.set(color, (overlap.get(color) ?? 0) + 1);
    }
    let best = -1, mostShared = 0;
    for (const [color, shared] of overlap) {
      if (shared > mostShared) {
        best = color;
        mostShared = shared;
      }
    }
    if (best >= 0) assign(path, best);
    else uncolored.push(path);
  }
  let next = 0;
  for (const path of uncolored) {
    while (used.has(next)) next++;
    assign(path, next++);
  }
  return colors;
}

export function setupBoard(canvas, read, edit, commit, announce) {
  const ctx = canvas.getContext('2d');
  let gesture = null, cursor = -1, frame = 0, printing = false;
  let pathColors = null;
  const label = (cell, size) => `Row ${Math.floor(cell / size) + 1}, column ${cell % size + 1}`;

  function draw() {
    frame = 0;
    const { grid, puzzle, marks, trials, discardedStart, status, settings, hint, checked } = read();
    if (!grid) return;
    const { size, count, a, b, color, edgeCount } = grid;
    const pixels = Math.max(1, Math.round(canvas.clientWidth * devicePixelRatio));
    if (canvas.width !== pixels || canvas.height !== pixels) canvas.width = canvas.height = pixels;
    const unit = pixels / size, css = getComputedStyle(canvas);
    const ink = (name) => css.getPropertyValue(name).trim();
    const x = (cell) => (cell % size + .5) * unit;
    const y = (cell) => (Math.floor(cell / size) + .5) * unit;
    ctx.fillStyle = printing ? '#fff' : ink('--paper');
    ctx.fillRect(0, 0, pixels, pixels);
    for (let cell = 0; cell < count; cell++) {
      if (puzzle.black[cell]) ctx.fillStyle = printing ? '#333' : ink('--block');
      else if (!printing && settings.parity && color[cell]) ctx.fillStyle = ink('--checker');
      else continue;
      ctx.fillRect(x(cell) - unit / 2, y(cell) - unit / 2, unit, unit);
    }
    ctx.lineWidth = devicePixelRatio * .8;
    ctx.strokeStyle = printing ? '#aaa' : ink('--grid');
    ctx.beginPath();
    for (let i = 1; i < size; i++) {
      ctx.moveTo(i * unit, 0); ctx.lineTo(i * unit, pixels);
      ctx.moveTo(0, i * unit); ctx.lineTo(pixels, i * unit);
    }
    ctx.stroke();
    if (printing) return;

    pathColors = settings.colorLines ? assignPathColors(status.components, count, pathColors) : null;
    const palette = pathColors ? ink('--board-path-palette').split(/\s+/) : [];
    const lightness = ink('--board-path-lightness');
    if (cursor >= 0 && cursor < count && canvas.matches(':focus-visible')) {
      ctx.strokeStyle = ink('--board-line');
      ctx.lineWidth = Math.max(1.5 * devicePixelRatio, unit * .055);
      ctx.strokeRect(x(cursor) - unit * .39, y(cursor) - unit * .39, unit * .78, unit * .78);
    }

    const showErrors = settings.errors || checked !== null;
    const gap = Math.max(unit * .11, 2 * devicePixelRatio);
    const cross = (cx, cy) => {
      ctx.beginPath();
      ctx.moveTo(cx - gap, cy - gap);
      ctx.lineTo(cx + gap, cy + gap);
      ctx.moveTo(cx - gap, cy + gap);
      ctx.lineTo(cx + gap, cy - gap);
      ctx.stroke();
    };
    ctx.lineCap = 'round';
    for (let cell = 0; settings.unvisited && cell < count; cell++) {
      if (puzzle.black[cell] || status.degree[cell]) continue;
      ctx.fillStyle = ink('--board-neutral');
      ctx.beginPath();
      ctx.arc(x(cell), y(cell), unit * .07, 0, Math.PI * 2);
      ctx.fill();
    }
    for (let edge = 0; edge < edgeCount; edge++) {
      const from = a[edge], to = b[edge], value = marks[edge];
      const blocked = puzzle.black[from] || puzzle.black[to];
      const cx = (x(from) + x(to)) / 2, cy = (y(from) + y(to)) / 2;
      if (hint?.edge === edge) {
        ctx.fillStyle = ink('--warm');
        ctx.beginPath();
        ctx.arc(cx, cy, unit * .26, 0, Math.PI * 2);
        ctx.fill();
      }
      if (value === UNKNOWN && !(blocked && settings.blocked)) continue;
      const error = checked?.has(edge) || showErrors && (status.invalid.has(edge) || value === ON &&
        status.closed.has(from) && status.closed.has(to));
      const trialMark = trials.some(({ base }) => base[edge] !== value);
      if (!error && value === ON && pathColors) {
        const index = pathColors[from];
        ctx.strokeStyle = palette[index] ?? `hsl(${(index * 137.508) % 360} 45% ${lightness})`;
      } else {
        ctx.strokeStyle = ink(error ? '--board-error' : trialMark ? '--board-trial' :
          value === ON ? '--board-line' : blocked ? '--board-neutral' : '--board-mark');
      }
      ctx.lineWidth = value === ON ? unit * .115 : Math.max(devicePixelRatio, unit * .046);
      if (value === ON) {
        ctx.setLineDash(error || trialMark ? [unit * .15, unit * .11] : []);
        ctx.beginPath();
        ctx.moveTo(x(from), y(from));
        ctx.lineTo(x(to), y(to));
        ctx.stroke();
        ctx.setLineDash([]);
      } else {
        cross(cx, cy);
        if (error || trialMark) {
          ctx.beginPath();
          ctx.arc(cx, cy, unit * .2, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
    }

    const starts = new Map();
    for (const [index, trial] of trials.entries()) {
      if (trial.startEdge !== null) starts.set(trial.startEdge, index + 1);
    }
    if (discardedStart) starts.set(discardedStart.edge, discardedStart.level);
    if (!starts.size) return;

    const fontSize = Math.max(10 * devicePixelRatio, Math.min(12 * devicePixelRatio, unit * .28));
    const labelGap = 2 * devicePixelRatio;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const [edge, level] of starts) {
      const from = a[edge], to = b[edge], text = String(level);
      const discarded = discardedStart?.edge === edge;
      const horizontal = to - from === 1;
      const midX = (x(from) + x(to)) / 2, midY = (y(from) + y(to)) / 2;
      ctx.font = `${discarded ? 'italic ' : ''}650 ${fontSize}px ${ink('--body')}`;
      ctx.fillStyle = ink(discarded ? '--board-hint' : '--accent');
      if (horizontal) {
        const offset = fontSize / 2 + labelGap;
        ctx.fillText(text, midX, midY + (midY < fontSize + labelGap ? offset : -offset));
      } else {
        const width = ctx.measureText(text).width;
        const offset = width / 2 + labelGap;
        ctx.fillText(text, midX + (midX + width + labelGap > pixels ? -offset : offset), midY);
      }
    }
    ctx.restore();
  }

  function paint() {
    if (!frame) frame = requestAnimationFrame(draw);
  }

  function point(event) {
    const rect = canvas.getBoundingClientRect(), size = read().grid.size;
    return {
      x: (event.clientX - rect.left - canvas.clientLeft) * size / canvas.clientWidth,
      y: (event.clientY - rect.top - canvas.clientTop) * size / canvas.clientHeight,
    };
  }

  function cellAt({ x, y }, size) {
    return x >= 0 && y >= 0 && x < size && y < size ? Math.floor(y) * size + Math.floor(x) : -1;
  }

  function edgeAt(p) {
    const { grid, puzzle } = read();
    const { size, a, b, incident } = grid;
    const cell = cellAt(p, size);
    if (cell < 0) return -1;
    const col = cell % size, row = Math.floor(cell / size);
    const distances = [
      Math.hypot(p.x - col - 1, p.y - row - .5),
      Math.hypot(p.x - col - .5, p.y - row - 1),
      Math.hypot(p.x - col, p.y - row - .5),
      Math.hypot(p.x - col - .5, p.y - row),
    ];
    let best = -1, distance = .43;
    for (let d = 0; d < 4; d++) {
      const edge = incident[cell * 4 + d];
      if (distances[d] < distance && edge >= 0 && !puzzle.black[a[edge]] && !puzzle.black[b[edge]]) {
        best = edge;
        distance = distances[d];
      }
    }
    return best;
  }

  function apply(edge) {
    const { marks, grid, puzzle } = read();
    if (edge < 0 || puzzle.black[grid.a[edge]] || puzzle.black[grid.b[edge]]) return;
    if (gesture.value === undefined) gesture.value = marks[edge] === gesture.tool ? UNKNOWN : gesture.tool;
    if (marks[edge] === gesture.value) return;
    gesture.didEdit = true;
    edit(edge, gesture.value);
  }

  function moveTo(p) {
    const { grid } = read(), size = grid.size;
    const { last, cell } = gesture;
    const dx = p.x - last.x, dy = p.y - last.y;
    const steps = Math.max(1, Math.min(200, Math.ceil(Math.hypot(dx, dy) * 6)));
    let previous = cell;
    for (let i = 1; i <= steps; i++) {
      const next = cellAt({ x: last.x + dx * i / steps, y: last.y + dy * i / steps }, size);
      if (next === previous) continue;
      if (previous >= 0 && next >= 0) {
        const colDelta = next % size - previous % size;
        const rowDelta = Math.floor(next / size) - Math.floor(previous / size);
        if (Math.abs(colDelta) + Math.abs(rowDelta) === 1) {
          const direction = colDelta === 1 ? 0 : rowDelta === 1 ? 1 : colDelta === -1 ? 2 : 3;
          apply(grid.incident[previous * 4 + direction]);
        }
      }
      previous = next;
    }
    gesture.cell = previous;
    gesture.last = p;
  }

  function chooseTouchMark(event) {
    if (gesture.touchStart !== null && event.timeStamp - gesture.touchStart >= 450) {
      gesture.tool = OFF;
    }
  }

  function stop(event, click = false) {
    if (!gesture || event.pointerId !== gesture.id) return;
    if (click) {
      const p = point(event);
      if (gesture.dragging) moveTo(p);
      else {
        chooseTouchMark(event);
        apply(edgeAt(p));
      }
    }
    const changed = gesture.didEdit;
    gesture = null;
    if (changed) commit();
    paint();
  }

  canvas.addEventListener('contextmenu', (event) => event.preventDefault());
  canvas.addEventListener('pointerdown', (event) => {
    const { grid, paused } = read();
    if (!grid || paused || gesture || ![0, 2].includes(event.button)) return;
    canvas.focus({ preventScroll: true });
    const p = point(event);
    gesture = { id: event.pointerId, start: p, last: p, cell: cellAt(p, grid.size),
      tool: event.button === 2 ? OFF : ON,
      touchStart: event.pointerType === 'touch' && event.button === 0 ? event.timeStamp : null };
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', (event) => {
    if (gesture?.id !== event.pointerId || read().paused) return;
    const p = point(event);
    if (gesture.dragging || Math.hypot(p.x - gesture.start.x, p.y - gesture.start.y) >= .26) {
      if (!gesture.dragging) chooseTouchMark(event);
      gesture.dragging = true;
      moveTo(p);
    }
  });
  canvas.addEventListener('pointerup', (event) => stop(event, true));
  canvas.addEventListener('pointercancel', stop);
  canvas.addEventListener('lostpointercapture', stop);

  canvas.addEventListener('focus', () => {
    if (cursor < 0 && read().puzzle) cursor = read().puzzle.black.findIndex((value) => !value);
    paint();
  });
  canvas.addEventListener('blur', paint);
  canvas.addEventListener('keydown', (event) => {
    const { grid, puzzle, marks, keyboardTool, paused } = read();
    const direction = ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'].indexOf(event.key);
    if (!grid || paused || direction < 0 || event.altKey || event.metaKey || event.ctrlKey) return;
    event.preventDefault();
    const next = grid.neighbors[4 * cursor + direction], edge = grid.incident[4 * cursor + direction];
    if (next < 0) return;
    if (event.shiftKey && !puzzle.black[cursor] && !puzzle.black[next]) {
      edit(edge, marks[edge] === keyboardTool ? UNKNOWN : keyboardTool);
      commit();
    }
    cursor = next;
    const paths = grid.incident.slice(4 * cursor, 4 * cursor + 4);
    const directions = ['right', 'down', 'left', 'up'];
    const connections = [...paths].flatMap((e, d) => marks[e] === ON ? ['line ' + directions[d]] :
      marks[e] === OFF ? ['cross ' + directions[d]] : []);
    announce(`${label(cursor, grid.size)}, ${puzzle.black[cursor] ? 'black cell' : 'white cell'}${connections.length ? ', ' + connections.join(', ') : ''}`);
    paint();
  });

  new ResizeObserver(paint).observe(canvas);
  window.addEventListener('beforeprint', () => { printing = true; draw(); });
  window.addEventListener('afterprint', () => { printing = false; paint(); });
  return { paint, reset() {
    cursor = read().puzzle?.black.findIndex((value) => !value) ?? -1;
    gesture = null;
    pathColors = null;
    paint();
  },
    busy() { return gesture !== null; } };
}
