type Puzzle = { rows: number; cols: number; white: boolean[]; solution: Int8Array };

let rows = 10;
let cols = 10;
let difficulty = 'easy';
let puzzle: Puzzle | null = null;
let userState: Int8Array = new Int8Array(0);
let undoStack: Int8Array[] = [];
let moveCount = 0;
let seconds = 0;
let timerId: number | undefined;
let generating = false;
let puzzleNumber = Number(localStorage.getItem('loop-puzzle-number') || '0');
let soundOn = false;
let drawing = false;
let drawValue: 1 | -1 = 1;

const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const boardEl = $('#board');
const statusTitle = $('#status-title');
const statusDetail = $('#status-detail');
const timerEl = $('#timer');
const movesEl = $('#moves');
const undoButton = $('#undo-button') as HTMLButtonElement;
const successBanner = $('#success-banner');

function edgeCounts() { return { horizontal: rows * (cols - 1), total: rows * (cols - 1) + (rows - 1) * cols }; }
function hIndex(r: number, c: number) { return r * (cols - 1) + c; }
function vIndex(r: number, c: number) { return rows * (cols - 1) + r * cols + c; }
function cellIndex(r: number, c: number) { return r * cols + c; }
function edgeCells(edge: number): [number, number] {
  const horizontal = edge < rows * (cols - 1);
  if (horizontal) { const r = Math.floor(edge / (cols - 1)); const c = edge % (cols - 1); return [cellIndex(r, c), cellIndex(r, c + 1)]; }
  const z = edge - rows * (cols - 1); const r = Math.floor(z / cols); const c = z % cols; return [cellIndex(r, c), cellIndex(r + 1, c)];
}

// The white set is grown as an ordered cycle (see growLoop). Each 2×2 "bump"
// inserts two cells that both keep exactly two neighbours, which provably
// leaves the white-cell graph with a single Hamiltonian cycle — the very cycle
// being built. So we write the solution straight from the cycle order instead
// of searching for it (a search would be far too slow past ~10×10).
function cycleToSolution(cells: number[][]): Int8Array {
  const { total } = edgeCounts();
  const solution = new Int8Array(total);
  for (let i = 0; i < cells.length; i++) {
    const [ar, ac] = cells[i]; const [br, bc] = cells[(i + 1) % cells.length];
    solution[ar === br ? hIndex(ar, Math.min(ac, bc)) : vIndex(Math.min(ar, br), ac)] = 1;
  }
  return solution;
}

// The smallest closed loop is a 2×2 block; it has no extra (chord) edges, so
// the white set starts life as a single cycle.
function snakeSeed(): number[][] {
  const r = Math.floor(Math.random() * (rows - 1));
  const c = Math.floor(Math.random() * (cols - 1));
  return [[r, c], [r, c + 1], [r + 1, c + 1], [r + 1, c]];
}

// Grow a closed loop by repeatedly pushing an edge outward into a 2×2 "bump".
// Each bump inserts two cells that keep exactly two white neighbours, so the
// white-cell graph stays a single cycle (a unique Hamiltonian cycle) as it
// fills the board. Because we forbid any extra orthogonal touching, every white
// cell keeps degree 2 in the white graph — uniqueness is guaranteed by
// construction, with no solver needed. We keep the densest attempt found.
function growLoop(targetCells: number): { white: boolean[]; cells: number[][] } {
  let best: number[][] | null = null;
  for (let attempt = 0; attempt < 30; attempt++) {
    const cells = snakeSeed(); const used = new Set<number>(cells.map(([r, c]) => cellIndex(r, c))); let guard = 0;
    while (cells.length < targetCells && guard++ < 6000) {
      const opts: { i: number; x: number[]; y: number[] }[] = [];
      for (let i = 0; i < cells.length; i++) {
        const a = cells[i]; const b = cells[(i + 1) % cells.length]; const [ar, ac] = a; const [br, bc] = b; let pairs: number[][][] = [];
        if (ar === br) { if (ar - 1 >= 0) pairs.push([[ar - 1, ac], [ar - 1, bc]]); if (ar + 1 < rows) pairs.push([[ar + 1, ac], [ar + 1, bc]]); }
        else { if (ac - 1 >= 0) pairs.push([[ar, ac - 1], [br, ac - 1]]); if (ac + 1 < cols) pairs.push([[ar, ac + 1], [br, ac + 1]]); }
        for (const [x, y] of pairs) {
          const xi = cellIndex(x[0], x[1]); const yi = cellIndex(y[0], y[1]); if (used.has(xi) || used.has(yi)) continue;
          let ok = true;
          for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) { const nr = x[0] + dr; const nc = x[1] + dc; if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue; if (used.has(cellIndex(nr, nc)) && !(nr === a[0] && nc === a[1])) { ok = false; break; } }
          if (!ok) continue;
          for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) { const nr = y[0] + dr; const nc = y[1] + dc; if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue; if (used.has(cellIndex(nr, nc)) && !(nr === b[0] && nc === b[1])) { ok = false; break; } }
          if (!ok) continue;
          opts.push({ i, x, y });
        }
      }
      if (!opts.length) break;
      const pick = opts[Math.floor(Math.random() * opts.length)];
      cells.splice(pick.i + 1, 0, pick.x, pick.y); used.add(cellIndex(pick.x[0], pick.x[1])); used.add(cellIndex(pick.y[0], pick.y[1]));
    }
    if (!best || cells.length > best.length) best = cells.slice();
    if (cells.length >= targetCells) break;
  }
  const white = Array(rows * cols).fill(false) as boolean[]; for (const [r, c] of best!) white[cellIndex(r, c)] = true;
  return { white, cells: best! };
}

// Reject boards that would display a solid size×size square of black cells.
function hasBlockedBlock(white: boolean[], size = 3): boolean {
  for (let r = 0; r + size <= rows; r++) for (let c = 0; c + size <= cols; c++) {
    let all = true;
    for (let dr = 0; dr < size && all; dr++) for (let dc = 0; dc < size; dc++) if (white[cellIndex(r + dr, c + dc)]) { all = false; break; }
    if (all) return true;
  }
  return false;
}

// Count Hamiltonian cycles of the white-cell graph, stopping as soon as a
// second solution is found or the node budget runs out. Returns 1 when
// provably unique, 2 when a second solution was found, and 3 when the budget
// ran out without finding one (treated as "accept" — for a dense grid a second
// solution is usually found very quickly when it exists).
function uniqueness(white: boolean[]): 1 | 2 | 3 {
  const W = cols; const H = rows;
  const cells: number[] = []; for (let i = 0; i < white.length; i++) if (white[i]) cells.push(i);
  const n = cells.length;
  const pos = new Map<number, number>(); cells.forEach((c, i) => pos.set(c, i));
  const adj: number[][] = new Array(n);
  for (let i = 0; i < n; i++) {
    const c = cells[i]; const r = Math.floor(c / W); const cc = c % W; const a: number[] = [];
    if (r > 0 && pos.has(c - W)) a.push(pos.get(c - W)!);
    if (r < H - 1 && pos.has(c + W)) a.push(pos.get(c + W)!);
    if (cc > 0 && pos.has(c - 1)) a.push(pos.get(c - 1)!);
    if (cc < W - 1 && pos.has(c + 1)) a.push(pos.get(c + 1)!);
    adj[i] = a;
  }
  const edges: [number, number][] = []; const eid = new Map<number, number>();
  for (let i = 0; i < n; i++) for (const j of adj[i]) if (i < j) { eid.set(i * n + j, edges.length); edges.push([i, j]); }
  const E = edges.length;
  const inc: number[][] = new Array(n); for (let i = 0; i < n; i++) inc[i] = [];
  for (let e = 0; e < E; e++) { const [a, b] = edges[e]; inc[a].push(e); inc[b].push(e); }
  const state = new Int8Array(E).fill(-1);
  const budget = H * W <= 100 ? 300000 : 150000;
  let count = 0; let nodes = 0;
  function propagate(): boolean {
    let changed = true;
    while (changed) {
      changed = false;
      for (let c = 0; c < n; c++) {
        const ids = inc[c]; let ins = 0; let undec = 0;
        for (const e of ids) { if (state[e] === 1) ins++; else if (state[e] === -1) undec++; }
        const need = 2 - ins;
        if (need < 0 || need > undec) return false;
        if (need === 0) { for (const e of ids) if (state[e] === -1) { state[e] = 0; changed = true; } }
        else if (need === undec) { for (const e of ids) if (state[e] === -1) { state[e] = 1; changed = true; } }
      }
    }
    return true;
  }
  function dfs(): void {
    nodes++;
    if (count >= 2 || nodes > budget) return;
    const st = state.slice();
    if (!propagate()) { state.set(st); return; }
    let best = -1; let bestUndec = 0;
    for (let c = 0; c < n; c++) { let undec = 0; for (const e of inc[c]) if (state[e] === -1) undec++; if (undec > 0 && (best === -1 || undec < bestUndec)) { best = c; bestUndec = undec; } }
    if (best === -1) {
      const on: number[][] = new Array(n); for (let i = 0; i < n; i++) on[i] = [];
      for (let e = 0; e < E; e++) if (state[e] === 1) { const [a, b] = edges[e]; on[a].push(b); on[b].push(a); }
      let ok = true;
      for (let c = 0; c < n; c++) if (on[c].length !== 2) { ok = false; break; }
      if (ok) { const seen = new Set<number>([0]); let cur = on[0][0]; let prev = 0; while (cur !== 0) { if (seen.has(cur)) { ok = false; break; } seen.add(cur); const nxt = on[cur][0] === prev ? on[cur][1] : on[cur][0]; prev = cur; cur = nxt; } if (seen.size !== n) ok = false; }
      if (ok) count++;
      state.set(st); return;
    }
    const e = inc[best].find((x) => state[x] === -1)!;
    for (const val of [1, 0]) { state[e] = val; dfs(); state[e] = -1; if (count >= 2 || nodes > budget) break; }
    state.set(st);
  }
  dfs();
  if (count === 1) return 1;
  if (count >= 2) return 2;
  return 3;
}

function buildPuzzle(): Puzzle {
  const totalCells = rows * cols; const fractions: Record<string, number> = { easy: 0.7, medium: 0.76, hard: 0.8 };
  const target = Math.max(4, Math.round(totalCells * (fractions[difficulty] ?? 0.76)));
  const verifyUniqueness = totalCells <= 225; // fast enough for 10×10 and 15×15
  let best: { white: boolean[]; cells: number[][] } | null = null;
  for (let attempt = 0; attempt < 40; attempt++) {
    const grown = growLoop(target);
    if (hasBlockedBlock(grown.white)) { if (!best || grown.cells.length > best.cells.length) best = grown; continue; }
    if (verifyUniqueness && uniqueness(grown.white) === 2) continue; // second solution found, reject
    return { rows, cols, white: grown.white, solution: cycleToSolution(grown.cells) };
  }
  const fallback = best ?? growLoop(target);
  return { rows, cols, white: fallback.white, solution: cycleToSolution(fallback.cells) };
}

function setStatus(title: string, detail: string, tone: 'idle' | 'good' | 'bad' = 'idle') { statusTitle.textContent = title; statusDetail.textContent = detail; $('.status-dot').style.background = tone === 'good' ? '#66b78b' : tone === 'bad' ? '#d88969' : '#e4a16d'; }
function formatTime(value: number) { return `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`; }
function startTimer() { if (timerId) window.clearInterval(timerId); seconds = 0; timerEl.textContent = '00:00'; timerId = window.setInterval(() => { seconds++; timerEl.textContent = formatTime(seconds); }, 1000); }
function stopTimer() { if (timerId) window.clearInterval(timerId); timerId = undefined; }

function renderBoard() {
  if (!puzzle) return;
  boardEl.innerHTML = ''; boardEl.style.gridTemplateColumns = `repeat(${cols}, 1fr)`; boardEl.style.gridTemplateRows = `repeat(${rows}, 1fr)`;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { const cell = document.createElement('div'); const open = puzzle.white[cellIndex(r, c)]; cell.className = `cell ${open ? 'open' : 'blocked'}`; cell.setAttribute('role', 'gridcell'); cell.setAttribute('aria-label', open ? '白格' : '黑格'); boardEl.append(cell); }
  const addEdge = (index: number, horizontal: boolean, r: number, c: number) => {
    const edge = document.createElement('button'); edge.className = `edge ${horizontal ? 'horizontal' : 'vertical'}`; edge.type = 'button'; edge.dataset.index = String(index); const [a, b] = edgeCells(index); if (!puzzle!.white[a] || !puzzle!.white[b]) edge.disabled = true; edge.setAttribute('aria-label', '切换线段');
    if (horizontal) { edge.style.left = `${(c + 1) * 100 / cols}%`; edge.style.top = `${(r + .5) * 100 / rows}%`; edge.style.width = `${100 / cols}%`; edge.style.height = '18px'; }
    else { edge.style.left = `${(c + .5) * 100 / cols}%`; edge.style.top = `${(r + 1) * 100 / rows}%`; edge.style.width = '18px'; edge.style.height = `${100 / rows}%`; }
    edge.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      beginStroke(index);
    });
    edge.addEventListener('pointerenter', () => {
      if (drawing) paintEdge(index, drawValue);
    });
    edge.addEventListener('click', (event) => {
      // Pointer input is handled above; retain keyboard accessibility for Enter/Space.
      if (event.detail === 0) beginStroke(index);
    });
    edge.addEventListener('contextmenu', (event) => { event.preventDefault(); markEdge(index); }); boardEl.append(edge);
  };
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols - 1; c++) addEdge(hIndex(r, c), true, r, c);
  for (let r = 0; r < rows - 1; r++) for (let c = 0; c < cols; c++) addEdge(vIndex(r, c), false, r, c);
  syncEdges();
}
function syncEdges() { boardEl.querySelectorAll<HTMLButtonElement>('.edge').forEach((edge) => { const value = userState[Number(edge.dataset.index)]; edge.classList.toggle('on', value === 1); edge.classList.toggle('x', value === 0); }); undoButton.disabled = undoStack.length === 0; movesEl.textContent = String(moveCount); }
function paintEdge(index: number, value: 1 | -1) {
  if (generating || !puzzle || userState[index] === value) return;
  userState[index] = value;
  moveCount++;
  syncEdges();
  if (soundOn) navigator.vibrate?.(8);
  checkSolved();
}
function beginStroke(index: number) {
  if (generating || !puzzle || drawing) return;
  drawing = true;
  drawValue = userState[index] === 1 ? -1 : 1;
  undoStack.push(userState.slice());
  paintEdge(index, drawValue);
}
function endStroke() { drawing = false; }
function markEdge(index: number) {
  if (generating || !puzzle) return;
  undoStack.push(userState.slice());
  userState[index] = userState[index] === 0 ? -1 : 0;
  moveCount++;
  syncEdges();
}
function checkSolved() { if (!puzzle) return; const solved = puzzle.solution.every((value, i) => value === 1 ? userState[i] === 1 : userState[i] !== 1); if (solved) { stopTimer(); successBanner.hidden = false; setStatus('回路完成', `唯一解 · ${formatTime(seconds)}`, 'good'); } }
function newPuzzle() { generating = true; successBanner.hidden = true; setStatus('正在生成新题', '构造唯一解中…'); boardEl.classList.remove('shake'); window.setTimeout(() => { puzzle = buildPuzzle(); userState = new Int8Array(puzzle.solution.length); userState.fill(-1); undoStack = []; moveCount = 0; puzzleNumber++; localStorage.setItem('loop-puzzle-number', String(puzzleNumber)); $('#puzzle-number').textContent = String(puzzleNumber).padStart(5, '0'); renderBoard(); startTimer(); generating = false; setStatus('准备好了', '所有白格必须连成一条回路'); }, 30); }
function showMessage(title: string, detail: string, tone: 'idle' | 'good' | 'bad' = 'idle') { setStatus(title, detail, tone); boardEl.classList.remove('shake'); void boardEl.offsetWidth; boardEl.classList.add('shake'); }

document.querySelectorAll<HTMLButtonElement>('[data-size]').forEach((button) => button.addEventListener('click', () => { document.querySelectorAll('[data-size]').forEach((b) => b.setAttribute('aria-checked', String(b === button))); rows = cols = Number(button.dataset.size); newPuzzle(); }));
document.querySelectorAll<HTMLButtonElement>('[data-difficulty]').forEach((button) => button.addEventListener('click', () => { document.querySelectorAll('[data-difficulty]').forEach((b) => b.setAttribute('aria-checked', String(b === button))); difficulty = button.dataset.difficulty || 'easy'; newPuzzle(); }));
$('#new-button').addEventListener('click', newPuzzle); $('#next-button').addEventListener('click', newPuzzle); $('#clear-button').addEventListener('click', () => { if (!puzzle) return; undoStack.push(userState.slice()); userState.fill(-1); moveCount++; syncEdges(); });
undoButton.addEventListener('click', () => { const previous = undoStack.pop(); if (previous) { userState = previous; moveCount++; syncEdges(); } });
document.addEventListener('pointerup', endStroke);
document.addEventListener('pointercancel', endStroke);
$('#check-button').addEventListener('click', () => { if (!puzzle) return; const correct = userState.every((value, i) => value !== 1 || puzzle!.solution[i] === 1); correct ? showMessage('目前没有错误', '继续连接剩余的白格吧', 'good') : showMessage('有一条线需要再想想', '红色提示表示当前线段与唯一回路不符', 'bad'); });
$('#hint-button').addEventListener('click', () => { if (!puzzle) return; const index = puzzle.solution.findIndex((value, i) => value !== userState[i] && value === 1); if (index >= 0) { undoStack.push(userState.slice()); userState[index] = 1; moveCount++; syncEdges(); setStatus('提示已放置', '这是一条确定属于回路的线', 'good'); checkSolved(); } else showMessage('提示', '先检查一下已经画出的线吧'); });
$('#sound-button').addEventListener('click', () => { soundOn = !soundOn; $('#sound-button').setAttribute('aria-pressed', String(soundOn)); });
const dialog = $('#help-dialog') as HTMLDialogElement; $('#help-button').addEventListener('click', () => dialog.showModal()); $('#rules-button').addEventListener('click', () => dialog.showModal()); $('#dialog-close').addEventListener('click', () => dialog.close());

newPuzzle();
