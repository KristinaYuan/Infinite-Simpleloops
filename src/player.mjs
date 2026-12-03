import { ON, OFF, UNKNOWN, makeGrid, inspectLoop, Solver } from './solver.mjs';
import { SIZES } from './generator.mjs';
import { setupBoard } from './board.mjs';
import { icon } from './icons.mjs';
import firstPuzzle from './first-puzzle.mjs';

const $ = (id) => document.getElementById(id);
const themeKey = 'simple-loop-theme', storageKey = 'simple-loop-player-v1';
const seedPattern = /^[a-z0-9-]{1,48}$/;
const systemTheme = matchMedia('(prefers-color-scheme: dark)');
const historyDate = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' });
const settings = { colorLines: false, errors: true, unvisited: false, parity: false, blocked: false, prefetch: true };
let library = {}, lastKey, savedCurrent, record, grid, solver, status, marks;
let undo = [], redo = [], editBase = null, trials = [], discardedStart = null;
let keyboardTool = ON, checked = null, hint = null, paused = false, startedAt = null;
let clockTimeout;
let job = null, ready = null, prefetchTimer = null, storageWarning = false;

for (const el of document.querySelectorAll('[data-icon]')) el.innerHTML = icon(el.dataset.icon);

try {
  const saved = JSON.parse(localStorage.getItem(storageKey));
  if (saved) {
    Object.assign(settings, saved.settings);
    library = saved.library ?? {};
    lastKey = saved.lastKey;
    savedCurrent = saved.current;
  }
} catch {}

const board = setupBoard($('board'),
  () => ({ grid, puzzle: record?.puzzle, marks, trials, discardedStart, status, settings, hint, paused, checked, keyboardTool }),
  edit, commit, (text) => { $('cursor-info').textContent = text; });

function displayTime(ms) {
  const seconds = Math.floor(ms / 1000), minutes = Math.floor(seconds / 60);
  return [minutes, seconds % 60].map((n) => String(n).padStart(2, '0')).join(':');
}

function elapsed() {
  return (record?.elapsed ?? 0) + (startedAt === null ? 0 : performance.now() - startedAt);
}

function tick() {
  const ms = elapsed();
  $('time').textContent = displayTime(ms);
  if (startedAt !== null) clockTimeout = setTimeout(tick, Math.ceil(1000 - ms % 1000));
}

function stopClock() {
  if (startedAt === null) return;
  record.elapsed = elapsed();
  startedAt = null;
  clearTimeout(clockTimeout);
}

function clock() {
  if (status.solved || paused || document.hidden) {
    stopClock();
    tick();
  } else if (startedAt === null) {
    startedAt = performance.now();
    tick();
  }
}

function save() {
  if (!record) return;
  record.marks = [...marks];
  record.trials = trials.map(({ base, startEdge }) => ({ base, startEdge }));
  record.discardedStart = discardedStart;
  delete record.trial;
  delete record.started;
  const time = elapsed();
  record.completionTime = status.solved && !trials.length ? time : null;
  const active = { ...record, elapsed: time };
  const inHistory = library[lastKey] === record;
  const snapshot = inHistory ? { ...library, [lastKey]: active } : library;
  try {
    localStorage.setItem(storageKey, JSON.stringify({
      library: snapshot, lastKey, settings, current: inHistory ? undefined : active,
    }));
  } catch {
    if (storageWarning) return;
    storageWarning = true;
    feedback('Progress could not be saved in this browser.', 'error');
  }
}

function feedback(message, tone = '') {
  const el = $('feedback');
  el.textContent = message;
  el.dataset.tone = tone;
  el.hidden = !message;
}

function syncControls() {
  $('undo').disabled = paused || !undo.length;
  $('redo').disabled = paused || !redo.length;
  const hasAttemptState = record.assisted || trials.length || discardedStart ||
    undo.length || redo.length || hint || checked || keyboardTool !== ON || marks.some((mark) => mark !== UNKNOWN);
  $('restart').disabled = paused || !hasAttemptState;
  $('hint').disabled = paused || status.solved;
  $('hint').lastElementChild.textContent = hint ? 'Apply Hint' : 'Hint';
  $('check').disabled = paused;
  const depth = trials.length;
  $('trial').hidden = depth > 0;
  $('trial').disabled = paused || status.solved;
  $('trial-actions').hidden = depth === 0;
  $('trial-further').disabled = paused || status.solved;
  $('trial-apply').disabled = $('trial-discard').disabled = paused;
  $('trial-level').textContent = `Trial ${depth}`;
  const startEdge = trials.at(-1)?.startEdge;
  const anchor = discardedStart ?? (startEdge == null ? null : { edge: startEdge, level: depth });
  let description = depth ? `Trial ${depth} active.` : '';
  if (anchor) {
    const loc = (cell) => `row ${Math.floor(cell / grid.size) + 1}, column ${cell % grid.size + 1}`;
    const kind = discardedStart ? 'Discarded trial' : 'Trial';
    description = `${kind} ${anchor.level} started between ${loc(grid.a[anchor.edge])} and ${loc(grid.b[anchor.edge])}.`;
  }
  if ($('trial-location').textContent !== description) $('trial-location').textContent = description;
  $('paused').hidden = !paused;
  $('board').tabIndex = paused ? -1 : 0;
  $('pause').firstElementChild.innerHTML = icon(paused ? 'play' : 'pause');
  $('pause').setAttribute('aria-label', paused ? 'Resume' : 'Pause');
  $('pause').title = paused ? 'Resume' : 'Pause';
  $('favorite').setAttribute('aria-pressed', record.favorite);
  $('favorite').lastElementChild.textContent = record.favorite ? 'Favorited' : 'Favorite';
}

function render() {
  status = inspectLoop(grid, record.puzzle.black, marks);
  clock();
  syncControls();
  board.paint();
}

function openPuzzle(puzzle, reflect = true, resumeRecord) {
  stopClock();
  if (record) save();
  lastKey = `${puzzle.size}/${puzzle.seed}`;
  record = library[lastKey] ?? resumeRecord;
  if (!record) {
    record = { puzzle, marks: [], elapsed: 0, favorite: false };
    library[lastKey] = record;
  }
  grid = makeGrid(puzzle.size);
  solver = new Solver(grid);
  marks = record.marks.length === grid.edgeCount ? [...record.marks] : Array(grid.edgeCount).fill(UNKNOWN);
  const savedTrials = record.trials ?? (record.trial ? [{
    base: record.trial,
    startEdge: marks.findIndex((value, edge) => value !== record.trial[edge]),
  }] : []);
  trials = savedTrials.filter(({ base }) => base.length === grid.edgeCount)
    .map(({ base, startEdge }) => ({
      base, startEdge: Number.isInteger(startEdge) && startEdge >= 0 && startEdge < grid.edgeCount ? startEdge : null,
      undo: [], redo: [],
    }));
  discardedStart = record.discardedStart ?? null;
  resetBoardControls();
  if (reflect) {
    const url = new URL(location.href);
    if (url.searchParams.has('seed')) {
      url.searchParams.set('size', puzzle.size);
      url.searchParams.set('seed', puzzle.seed);
      history.replaceState(null, '', url);
    }
  }
  document.querySelector(`input[name=size][value="${puzzle.size}"]`).checked = true;
  $('board-size').textContent = `${puzzle.size} × ${puzzle.size}`;
  $('seed').textContent = `Puzzle ${puzzle.size}/${puzzle.seed}`;
  render();
  if (status.solved && !trials.length) feedback(`Solved in ${displayTime(elapsed())}`, 'success');
  save();
  schedulePrefetch();
}

function clearFeedback() {
  checked = hint = null;
  feedback('');
}

function resetBoardControls() {
  paused = false;
  undo = [];
  redo = [];
  editBase = null;
  keyboardTool = ON;
  $('cursor-info').textContent = '';
  clearFeedback();
  board.reset();
}

function restartPuzzle() {
  if (paused || board.busy()) return;
  const returnFocus = document.activeElement === $('restart');
  stopClock();
  delete record.assisted;
  replaceMarks(Array(grid.edgeCount).fill(UNKNOWN));
  trials = [];
  discardedStart = null;
  resetBoardControls();
  render();
  if (returnFocus) $('board').focus({ preventScroll: true });
  save();
}

function replaceMarks(next) {
  if (marks.some((value, edge) => value !== next[edge])) record.lastPlayedAt = Date.now();
  marks = next;
}

function edit(edge, value) {
  if (paused || marks[edge] === value) return;
  startMove();
  const trial = trials.at(-1);
  if (trial && trial.startEdge === null) trial.startEdge = edge;
  clearFeedback();
  marks[edge] = value;
  record.lastPlayedAt = Date.now();
  render();
}

function finishMove() {
  render();
  if (status.solved && trials.length) {
    feedback('Loop complete. Keep your trial changes to finish.', 'success');
  } else if (status.solved) {
    const time = elapsed();
    record.complete = true;
    if (!record.assisted && (record.best === undefined || time < record.best)) record.best = time;
    feedback(`Solved in ${displayTime(time)}`, 'success');
  }
  save();
}

function startMove() {
  editBase ??= { marks: marks.slice(), startEdge: trials.at(-1)?.startEdge ?? null };
  discardedStart = null;
}

function rememberMove(snapshot) {
  undo.push(snapshot);
  if (undo.length > 150) undo.shift();
  redo = [];
}

function commit() {
  if (!editBase) return;
  rememberMove(editBase);
  editBase = null;
  finishMove();
}

function restore(from, to) {
  if (paused || board.busy() || !from.length) return;
  const trial = trials.at(-1);
  to.push({ marks, startEdge: trial?.startEdge ?? null });
  const snapshot = from.pop();
  replaceMarks(snapshot.marks);
  if (trial) trial.startEdge = snapshot.startEdge;
  discardedStart = null;
  clearFeedback();
  finishMove();
}

function setPaused(value) {
  if (board.busy()) return;
  paused = value;
  clock();
  syncControls();
  $(paused ? 'resume' : 'pause').focus();
  save();
  board.paint();
}

function showHint() {
  if (paused || status.solved || board.busy()) return;
  if (hint) {
    const { edge, value } = hint;
    if (value !== UNKNOWN) record.assisted = true;
    edit(edge, value);
    commit();
    return;
  }
  hint = solver.hint(record.puzzle.black, marks, record.puzzle.solution);
  if (!hint) return;
  const loc = (cell) => `Row ${Math.floor(cell / grid.size) + 1}, column ${cell % grid.size + 1}`;
  const action = hint.value === ON ? 'draw a line on' : 'put an X on';
  const reasons = {
    conflict: 'Erase the highlighted mark. It conflicts with the solution.',
    degree: `${loc(hint.cell)} needs two lines and has only two available edges.`,
    subloop: 'A line here would close the loop before it visits every white cell.',
    parity: `The checkerboard balance forces this move. You must ${action} the highlighted edge.`,
    solution: 'The solution uses the highlighted edge.',
  };
  feedback(reasons[hint.kind]);
  syncControls();
  board.paint();
}

function check() {
  if (paused || board.busy()) return;
  hint = null;
  checked = new Set();
  for (let e = 0; e < marks.length; e++) {
    if (marks[e] !== UNKNOWN && marks[e] !== record.puzzle.solution[e]) checked.add(e);
  }
  if (status.invalid.size) feedback('A white cell has more than two lines.', 'error');
  else if (status.closed.size) feedback('A loop closes before visiting every white cell.', 'error');
  else if (checked.size) feedback(`Incorrect ${checked.size === 1 ? 'mark' : 'marks'} highlighted: ${checked.size}.`, 'error');
  else if (status.solved) feedback('The loop visits every white cell.', 'success');
  else if (marks.every((value) => value === UNKNOWN)) feedback('Start with a white cell that has only two available edges.');
  else feedback('All marks are correct so far.', 'success');
  syncControls();
  board.paint();
}

function beginTrial() {
  if (paused || status.solved || board.busy()) return;
  trials.push({ base: marks.slice(), startEdge: null, undo, redo });
  undo = [];
  redo = [];
  clearFeedback();
  render();
  if (trials.length === 1) $('board').focus({ preventScroll: true });
  save();
}

function endTrial(keep) {
  const depth = trials.length;
  if (!depth || paused || board.busy()) return;
  const level = trials.pop();
  undo = level.undo;
  redo = level.redo;
  if (!keep) {
    replaceMarks(level.base);
    if (level.startEdge !== null) discardedStart = { edge: level.startEdge, level: depth };
  } else if (marks.some((value, edge) => value !== level.base[edge])) {
    const parent = trials.at(-1);
    rememberMove({ marks: level.base, startEdge: parent?.startEdge ?? null });
    if (parent && parent.startEdge === null) parent.startEdge = level.startEdge;
  }
  clearFeedback();
  finishMove();
  if (!trials.length) $('board').focus({ preventScroll: true });
}

function randomSeed() {
  return Array.from(crypto.getRandomValues(new Uint32Array(2)), (value) => value.toString(36)).join('-');
}

function puzzleAddress(size, seed) {
  const gridSize = Number(size);
  return SIZES.includes(gridSize) && seedPattern.test(seed ?? '') ? { size: gridSize, seed } : null;
}

function addressFromQuery(query) {
  return puzzleAddress(query.get('size'), query.get('seed'));
}

function addressFromInput(value, size) {
  const input = value.trim().replace(/^puzzle\s+/i, '');
  if (seedPattern.test(input)) return puzzleAddress(size, input);
  const id = /^(\d+)\/([^/]+)$/.exec(input);
  if (id) return puzzleAddress(id[1], id[2]);
  try {
    const query = input.includes('?') ? new URL(input, location.href).searchParams : new URLSearchParams(input);
    return addressFromQuery(query);
  } catch {
    return null;
  }
}

function puzzleUrl({ size, seed }) {
  const url = new URL(location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('size', size);
  url.searchParams.set('seed', seed);
  return url.href;
}

function generationState(message, working) {
  $('generation').hidden = !message;
  const statusText = $('generation-status');
  if (statusText.textContent !== message) statusText.textContent = message;
  $('cancel').hidden = !working;
  $('generate').disabled = working;
  $('sizes').disabled = working;
}

function endJob() {
  if (!job) return;
  job.worker.terminate();
  job = null;
}

function schedulePrefetch() {
  clearTimeout(prefetchTimer);
  if (!settings.prefetch || document.hidden || !record || job || ready?.size === record.puzzle.size) return;
  prefetchTimer = setTimeout(() => {
    if (!job && settings.prefetch && !document.hidden) startJob(record.puzzle.size, null, false);
  }, 4000);
}

function startJob(size, seed, foreground) {
  clearTimeout(prefetchTimer);
  if (foreground && job?.size === size && !seed) {
    job.foreground = true;
    generationState(`Generating ${size} × ${size}…`, true);
    return;
  }
  endJob();
  if (foreground && !seed && ready?.size === size) {
    const puzzle = ready;
    ready = null;
    generationState('', false);
    openPuzzle(puzzle);
    return;
  }
  let worker;
  try {
    worker = new Worker(new URL('./generator-worker.mjs', import.meta.url), { type: 'module' });
  } catch {
    if (foreground) generationState('Could not start the puzzle generator.', false);
    return;
  }
  const task = { worker, size, foreground };
  job = task;
  if (foreground) generationState(`Generating ${size} × ${size}…`, true);
  worker.onmessage = ({ data }) => {
    if (job !== task) return;
    if (data.type === 'progress') {
      if (task.foreground) {
        const stage = data.stage === 'starter' ? 'Preparing' : 'Generating';
        generationState(`${stage} ${size} × ${size}…`, true);
      }
      return;
    }
    if (data.type === 'puzzle' && task.foreground) {
      const switchPuzzle = () => {
        if (job !== task) return;
        if (board.busy()) {
          generationState('New puzzle ready.', true);
          setTimeout(switchPuzzle, 100);
          return;
        }
        endJob();
        generationState('', false);
        openPuzzle(data.puzzle);
      };
      switchPuzzle();
      return;
    }
    endJob();
    if (data.type === 'puzzle') ready = data.puzzle;
    else if (task.foreground) {
      let message = 'Could not generate a puzzle. Try again.';
      if (data.type === 'exhausted') {
        message = seed ? 'Could not open this puzzle. Check its ID and grid size.' : 'Could not find a puzzle this time. Try again.';
      }
      generationState(message, false);
    }
  };
  worker.onerror = () => {
    if (job !== task) return;
    endJob();
    if (task.foreground) generationState('Could not start the puzzle generator.', false);
  };
  worker.postMessage({ size, seeds: seed ? [seed] : [randomSeed(), randomSeed(), randomSeed()] });
}

function openAddress({ size, seed }) {
  const key = `${size}/${seed}`;
  if (key === lastKey) {
    if (job?.foreground) endJob();
    generationState('', false);
    return;
  }
  const puzzle = library[key]?.puzzle ?? (size === firstPuzzle.size && seed === firstPuzzle.seed ? firstPuzzle : null);
  if (!puzzle) {
    startJob(size, seed, true);
    return;
  }
  endJob();
  generationState('', false);
  openPuzzle(puzzle);
}

$('generate').onclick = () => startJob(Number(document.querySelector('input[name=size]:checked').value), null, true);
$('cancel').onclick = () => { endJob(); generationState('Canceled.', false); };
$('undo').onclick = () => restore(undo, redo);
$('redo').onclick = () => restore(redo, undo);
$('restart').onclick = restartPuzzle;
$('hint').onclick = showHint;
$('check').onclick = check;
$('trial').onclick = $('trial-further').onclick = beginTrial;
$('trial-apply').onclick = () => endTrial(true);
$('trial-discard').onclick = () => endTrial(false);
$('pause').onclick = () => setPaused(!paused);
$('resume').onclick = () => setPaused(false);
$('print').onclick = () => print();
$('favorite').onclick = () => {
  record.favorite = !record.favorite;
  if (record.favorite) library[lastKey] = record;
  syncControls();
  save();
};

function historyEntries() {
  return Object.entries(library).reverse()
    .sort(([, a], [, b]) => (b.lastPlayedAt ?? 0) - (a.lastPlayedAt ?? 0));
}

function renderLibrary() {
  const list = $('library-list');
  const favoritesOnly = $('only-favorites').checked;
  list.replaceChildren();
  const history = historyEntries();
  $('clear-history').hidden = $('export-history').hidden = !history.length;
  const records = history.filter(([, entry]) => !favoritesOnly || entry.favorite);
  for (const [key, entry] of records) {
    const li = document.createElement('li'), button = document.createElement('button');
    const label = document.createElement('span'), info = document.createElement('small');
    const played = document.createElement('small'), playedLabel = document.createElement('span');
    li.className = 'library-entry';
    button.type = 'button';
    button.className = 'quiet library-open';
    label.className = 'library-title';
    label.textContent = `${entry.puzzle.size}×${entry.puzzle.size} · ${entry.puzzle.seed}`;
    if (entry.favorite) {
      const favorite = document.createElement('span');
      favorite.className = 'library-favorite';
      favorite.setAttribute('role', 'img');
      favorite.setAttribute('aria-label', 'Favorite');
      favorite.title = 'Favorite';
      favorite.textContent = '★';
      label.append(favorite);
    }
    played.title = 'Last played';
    playedLabel.className = 'sr-only';
    playedLabel.textContent = 'Last played ';
    played.append(playedLabel);
    if (Number.isFinite(entry.lastPlayedAt)) {
      const time = document.createElement('time');
      time.dateTime = new Date(entry.lastPlayedAt).toISOString();
      time.textContent = historyDate.format(entry.lastPlayedAt);
      played.append(time);
    } else {
      played.append('—');
    }
    const completionTime = historyCompletionTime(entry);
    info.className = 'library-status';
    info.textContent = completionTime === null ? 'In progress' : `Solved in ${displayTime(completionTime)}`;
    button.append(label, played, info);
    button.onclick = () => {
      endJob();
      generationState('', false);
      $('library').close();
      openPuzzle(entry.puzzle);
    };
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'icon-btn library-delete';
    remove.setAttribute('aria-label', `Delete puzzle ${key} from history`);
    remove.title = 'Delete from history';
    remove.innerHTML = `<span data-icon="trash">${icon('trash')}</span>`;
    remove.onclick = () => removeHistory(key);
    li.append(button, remove);
    list.append(li);
  }
  if (!records.length) {
    const li = document.createElement('li');
    li.textContent = history.length ? 'No favorites yet.' : 'No puzzle history yet.';
    list.append(li);
  }
}

function historyCompletionTime(entry) {
  if (entry.completionTime !== undefined) return entry.completionTime;
  // Older saves recorded past completions even after the player restarted.
  if (!entry.complete || entry.trial || entry.trials?.length) return null;
  const grid = makeGrid(entry.puzzle.size);
  return inspectLoop(grid, entry.puzzle.black, entry.marks).solved ? entry.elapsed : null;
}

function exportHistory() {
  save();
  const puzzles = historyEntries().map(([id, entry]) => {
    const { size, seed, black } = entry.puzzle;
    const completedIn = historyCompletionTime(entry);
    return {
      id, size, seed, url: puzzleUrl(entry.puzzle),
      favorite: entry.favorite,
      lastPlayedAt: Number.isFinite(entry.lastPlayedAt) ? new Date(entry.lastPlayedAt).toISOString() : null,
      status: completedIn === null ? 'in_progress' : 'completed',
      elapsedMs: Math.round(entry === record ? elapsed() : entry.elapsed),
      completionTimeMs: completedIn === null ? null : Math.round(completedIn),
      black, marks: entry.marks,
      trials: entry.trials ?? (entry.trial ? [{ base: entry.trial, startEdge: null }] : []),
    };
  });
  const data = {
    version: 1, exportedAt: new Date().toISOString(),
    markValues: { unknown: UNKNOWN, excluded: OFF, line: ON },
    puzzles,
  };
  const file = new Blob([JSON.stringify(data, null, 2) + '\n'], { type: 'application/json' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = 'simple-loop-history.json';
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function removeHistory(key) {
  const all = key === undefined;
  const question = all ? 'Clear all puzzle history, including favorites?' : `Delete puzzle ${key} from history?`;
  if (!confirm(question)) return;
  const list = $('library-list');
  const index = [...list.querySelectorAll('.library-delete')].indexOf(document.activeElement);
  if (all) library = {};
  else delete library[key];
  if (!Object.hasOwn(library, lastKey)) record.favorite = false;
  syncControls();
  save();
  renderLibrary();
  const remaining = list.querySelectorAll('.library-delete');
  (remaining[Math.min(index, remaining.length - 1)] ?? $('only-favorites')).focus();
}

$('only-favorites').onchange = renderLibrary;
$('clear-history').onclick = () => removeHistory();
$('export-history').onclick = exportHistory;
for (const size of SIZES) $('open-size').append(new Option(`${size}×${size}`, size));
function openError(message) {
  $('puzzle-id').setAttribute('aria-invalid', !!message);
  $('open-error').textContent = message;
  $('open-error').hidden = !message;
}

$('puzzle-id').oninput = () => openError('');
$('open-form').onsubmit = (event) => {
  event.preventDefault();
  const address = addressFromInput($('puzzle-id').value, $('open-size').value);
  if (!address) {
    openError('Enter a puzzle ID such as 10/simple-loop, a seed, or a puzzle link.');
    $('puzzle-id').focus();
    return;
  }
  $('open-dialog').close();
  openAddress(address);
};
for (const button of document.querySelectorAll('[data-dialog]')) {
  button.onclick = () => {
    if (button.dataset.dialog === 'library') renderLibrary();
    if (button.dataset.dialog === 'open-dialog') {
      $('open-form').reset();
      $('open-size').value = document.querySelector('input[name=size]:checked').value;
      openError('');
    }
    $(button.dataset.dialog).showModal();
  };
}

$('share').onclick = () => {
  $('share-url').value = puzzleUrl(record.puzzle);
  $('copy-status').textContent = '';
  $('share-dialog').showModal();
};

$('copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText($('share-url').value);
    $('copy-status').textContent = 'Link copied.';
  } catch {
    $('share-url').select();
    $('copy-status').textContent = 'Link selected. Copy it to share.';
  }
};

for (const checkbox of document.querySelectorAll('[data-setting]')) {
  const key = checkbox.dataset.setting;
  checkbox.checked = settings[key];
  checkbox.onchange = () => {
    settings[key] = checkbox.checked;
    if (!settings.prefetch && job && !job.foreground) endJob();
    if (settings.prefetch) schedulePrefetch();
    save();
    board.paint();
  };
}

try { $('theme').value = localStorage.getItem(themeKey) || 'system'; } catch {}
function setTheme() {
  const mode = $('theme').value, root = document.documentElement;
  const theme = mode === 'system' ? (systemTheme.matches ? 'dark' : 'light') : mode;
  if (root.dataset.theme === theme) return;
  root.classList.add('theme-changing');
  root.dataset.theme = theme;
  board.paint();
  requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('theme-changing')));
}
$('theme').onchange = () => {
  setTheme();
  try { localStorage.setItem(themeKey, $('theme').value); } catch {}
};
systemTheme.addEventListener('change', setTheme);

document.addEventListener('keydown', (event) => {
  if (document.querySelector('dialog[open]') || event.target.matches('input, select, textarea') || board.busy()) return;
  const key = event.key.toLowerCase();
  if ((event.ctrlKey || event.metaKey) && !event.altKey && key === 'z') {
    event.preventDefault();
    if (event.shiftKey) $('redo').click();
    else $('undo').click();
  }
  if (!event.metaKey && !event.ctrlKey && !event.altKey && event.target === $('board')) {
    if (key !== 'l' && key !== 'x') return;
    keyboardTool = key === 'l' ? ON : OFF;
    $('cursor-info').textContent = key === 'l' ? 'Keyboard tool: line' : 'Keyboard tool: cross';
    syncControls();
  }
});

document.addEventListener('visibilitychange', () => {
  clock();
  save();
  if (!document.hidden) schedulePrefetch();
});
window.addEventListener('pagehide', () => { stopClock(); save(); });
window.addEventListener('pageshow', clock);
window.addEventListener('storage', (event) => {
  if (event.key !== storageKey || !event.newValue) return;
  let incoming;
  try { incoming = JSON.parse(event.newValue)?.library; } catch { return; }
  if (!incoming) return;
  const keys = Object.keys(library);
  const historyChanged = keys.length !== Object.keys(incoming).length ||
    keys.some((key) => {
      const before = library[key], after = incoming[key];
      return !after || before.lastPlayedAt !== after.lastPlayedAt ||
        before.completionTime !== after.completionTime || before.favorite !== after.favorite;
    });
  const favorite = incoming[lastKey]?.favorite ?? false;
  if (Object.hasOwn(incoming, lastKey)) {
    const playedAt = incoming[lastKey].lastPlayedAt;
    if (playedAt > (record.lastPlayedAt ?? 0)) record.lastPlayedAt = playedAt;
    incoming[lastKey] = record;
  }
  library = incoming;
  if (record.favorite !== favorite) {
    record.favorite = favorite;
    syncControls();
  }
  if (historyChanged && $('library').open) renderLibrary();
});
setInterval(() => { if (startedAt !== null) save(); }, 12000);

setTheme();
const requested = addressFromQuery(new URLSearchParams(location.search));
const initialRecord = (requested && library[`${requested.size}/${requested.seed}`]) || library[lastKey] || savedCurrent;
openPuzzle(initialRecord?.puzzle || firstPuzzle, false, initialRecord);
if (requested) openAddress(requested);
