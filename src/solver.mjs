export const UNKNOWN = -1;
export const OFF = 0;
export const ON = 1;

// Edge IDs are fixed for a size, including edges touching shaded cells.
export function makeGrid(size) {
  const count = size * size;
  const cells = Array.from({ length: count }, (_, i) => i);
  const a = [], b = [];
  const neighbors = new Int16Array(count * 4).fill(-1);
  const incident = new Int16Array(count * 4).fill(-1);
  const color = new Uint8Array(count);

  function add(from, to, direction) {
    const reverse = (direction + 2) % 4;
    neighbors[4 * from + direction] = to;
    neighbors[4 * to + reverse] = from;
    incident[4 * from + direction] = incident[4 * to + reverse] = a.length;
    a.push(from);
    b.push(to);
  }
  for (const cell of cells) {
    const row = Math.floor(cell / size), col = cell % size;
    color[cell] = (row + col) % 2;
    if (col + 1 < size) add(cell, cell + 1, 0);
    if (row + 1 < size) add(cell, cell + size, 1);
  }
  const squares = [];
  for (let row = 0; row + 1 < size; row++) {
    for (let col = 0; col + 1 < size; col++) {
      const tl = row * size + col, tr = tl + 1, bl = tl + size, br = bl + 1;
      squares.push({
        cells: [tl, tr, br, bl],
        edges: [incident[4 * tl], incident[4 * tr + 1], incident[4 * bl], incident[4 * tl + 1]],
      });
    }
  }
  return { size, count, cells, a, b, color, incident, neighbors, squares, edgeCount: a.length };
}

export function inspectLoop(grid, black, marks) {
  const { count, cells, a, b, incident, neighbors, edgeCount } = grid;
  const degree = new Uint8Array(count), seen = new Uint8Array(count);
  const invalid = new Set(), closed = new Set();
  const components = [];
  let active = 0;
  for (const cell of cells) if (!black[cell]) active++;
  for (let edge = 0; edge < edgeCount; edge++) {
    if (marks[edge] !== ON) continue;
    degree[a[edge]]++;
    degree[b[edge]]++;
    if (black[a[edge]] || black[b[edge]]) invalid.add(edge);
  }
  for (const cell of cells) {
    if (degree[cell] > 2) {
      for (let d = 0; d < 4; d++) {
        const edge = incident[4 * cell + d];
        if (marks[edge] === ON) invalid.add(edge);
      }
    }
  }
  let solved = false;
  for (const cell of cells) {
    if (!degree[cell] || seen[cell]) continue;
    const queue = [cell];
    seen[cell] = 1;
    let cycle = true;
    for (let i = 0; i < queue.length; i++) {
      const current = queue[i];
      if (degree[current] !== 2) cycle = false;
      for (let d = 0; d < 4; d++) {
        const next = neighbors[4 * current + d], edge = incident[4 * current + d];
        if (marks[edge] === ON && !seen[next]) {
          seen[next] = 1;
          queue.push(next);
        }
      }
    }
    components.push(queue);
    if (!cycle) continue;
    if (queue.length === active && !invalid.size && active >= 4) solved = true;
    else for (const current of queue) closed.add(current);
  }
  return { solved, invalid, closed, degree, components };
}

export class Solver {
  constructor(grid) {
    this.grid = grid;
    this.state = new Int8Array(grid.edgeCount);
    this.parent = new Int16Array(grid.count);
    this.queue = new Int16Array(grid.count * 6);
    this.queued = new Uint8Array(grid.count);
    this.seen = new Uint8Array(grid.count);
    this.index = new Int16Array(grid.count);
    this.low = new Int16Array(grid.count);
    this.component = new Int16Array(grid.count);
    this.stack = new Int16Array(grid.count);
  }

  initialize(black, marks) {
    const { cells, color, a, b, edgeCount } = this.grid;
    this.black = black;
    this.active = 0;
    let balance = 0;
    for (const cell of cells) {
      if (black[cell]) continue;
      this.active++;
      balance += color[cell] ? -1 : 1;
    }
    for (let e = 0; e < edgeCount; e++) {
      const mark = marks ? marks[e] : UNKNOWN;
      if (black[a[e]] || black[b[e]]) {
        if (mark === ON) return false;
        this.state[e] = OFF;
      } else {
        this.state[e] = mark;
      }
    }
    return this.active >= 4 && balance === 0;
  }

  find(cell) {
    const parent = this.parent;
    while (parent[cell] >= 0) cell = parent[cell];
    return cell;
  }

  // With a valid witness, every other degree-two assignment differs along
  // directed alternating cycles. An edge between SCCs cannot change its value.
  forceAlternating(witness) {
    const { cells, incident, neighbors, color, a, b, edgeCount } = this.grid;
    const { state, index, low, component, stack } = this;
    index.fill(-1);
    component.fill(-1);
    let time = 0, top = 0;
    function visit(cell) {
      low[cell] = index[cell] = time++;
      stack[top++] = cell;
      for (let d = 0; d < 4; d++) {
        const offset = cell * 4 + d, edge = incident[offset];
        if (state[edge] !== UNKNOWN || witness[edge] !== color[cell]) continue;
        const next = neighbors[offset];
        if (index[next] < 0) {
          visit(next);
          low[cell] = Math.min(low[cell], low[next]);
        } else if (component[next] < 0) {
          low[cell] = Math.min(low[cell], index[next]);
        }
      }
      if (low[cell] !== index[cell]) return;
      let next;
      do {
        next = stack[--top];
        component[next] = cell;
      } while (next !== cell);
    }
    for (const cell of cells) if (index[cell] < 0) visit(cell);
    let changed = false;
    for (let edge = 0; edge < edgeCount; edge++) {
      if (state[edge] !== UNKNOWN || component[a[edge]] === component[b[edge]]) continue;
      state[edge] = witness[edge];
      changed = true;
    }
    return changed;
  }

  propagate(witness, explain = false) {
    const { cells, a, b, incident, neighbors, edgeCount } = this.grid;
    const { state, black, parent, queue, queued } = this;
    let changed;
    do {
      let head = 0, tail = 0;
      queued.fill(0);
      for (const cell of cells) {
        if (black[cell]) continue;
        queue[tail++] = cell;
        queued[cell] = 1;
      }
      while (head < tail) {
        const cell = queue[head++];
        queued[cell] = 0;
        const offset = cell * 4;
        let on = 0, unknown = 0;
        for (let d = 0; d < 4; d++) {
          const value = state[incident[offset + d]];
          on += value === ON;
          unknown += value === UNKNOWN;
        }
        if (on > 2 || on + unknown < 2) return -1;
        if (!unknown || (on < 2 && on + unknown > 2)) continue;
        for (let d = 0; d < 4; d++) {
          const edge = incident[offset + d];
          if (state[edge] !== UNKNOWN) continue;
          const value = on === 2 ? OFF : ON;
          // A filled cell rules out its other edges without visible crosses.
          if (explain && value === ON) return { edge, value, cell, kind: 'degree' };
          state[edge] = value;
          const next = neighbors[offset + d];
          if (!queued[next]) {
            queue[tail++] = next;
            queued[next] = 1;
          }
        }
      }

      parent.fill(-1);
      for (let edge = 0; edge < edgeCount; edge++) {
        if (state[edge] !== ON) continue;
        let x = this.find(a[edge]), y = this.find(b[edge]);
        if (x === y) {
          if (-parent[x] !== this.active) return -1;
          continue;
        }
        if (parent[x] > parent[y]) [x, y] = [y, x];
        parent[x] += parent[y];
        parent[y] = x;
      }
      let remaining = 0;
      changed = false;
      for (let edge = 0; edge < edgeCount; edge++) {
        if (state[edge] !== UNKNOWN) continue;
        const root = this.find(a[edge]);
        const pathSize = -parent[root];
        if (pathSize < this.active && root === this.find(b[edge])) {
          // Three sides of a single square also make the exclusion visible.
          if (explain && pathSize > 4) return { edge, value: OFF, kind: 'subloop' };
          state[edge] = OFF;
          changed = true;
        } else {
          remaining++;
        }
      }
      if (!changed) {
        if (!remaining) return 0;
        if (!witness || !this.forceAlternating(witness)) return remaining;
        changed = true;
      }
    } while (changed);
  }

  connected() {
    const { cells, incident, neighbors } = this.grid;
    const { black, state, seen, queue } = this;
    seen.fill(0);
    const first = cells.find((cell) => !black[cell]);
    queue[0] = first;
    seen[first] = 1;
    let tail = 1;
    for (let head = 0; head < tail; head++) {
      const cell = queue[head];
      for (let d = 0; d < 4; d++) {
        const offset = 4 * cell + d, edge = incident[offset], next = neighbors[offset];
        if (edge < 0 || state[edge] === OFF || seen[next]) continue;
        seen[next] = 1;
        queue[tail++] = next;
      }
    }
    return tail === this.active;
  }

  branchEdge() {
    const { cells, incident } = this.grid;
    let best = -1, fewest = 5;
    for (const cell of cells) {
      let count = 0, candidate;
      for (let d = 0; d < 4; d++) {
        const edge = incident[cell * 4 + d];
        if (this.state[edge] === UNKNOWN) {
          candidate = edge;
          count++;
        }
      }
      if (count < 2 || count >= fewest) continue;
      best = candidate;
      fewest = count;
      if (count === 2) break;
    }
    return best;
  }

  // Exhaust both values at each branch, stopping at two solutions. A node or
  // time budget can only return "unknown", even after finding one solution.
  verify(black, { marks, witness, maxNodes = 5000, deadline = Infinity } = {}) {
    const result = { status: 'none', nodes: 0, solution: null };
    if (!this.initialize(black, marks)) return result;
    if (witness && (!inspectLoop(this.grid, black, witness).solved ||
        this.state.some((value, e) => value !== UNKNOWN && value !== witness[e]))) {
      witness = undefined;
    }
    let count = 0, exhausted = false;
    const search = (matchingWitness) => {
      if (result.nodes >= maxNodes || performance.now() >= deadline) {
        exhausted = true;
        return;
      }
      result.nodes++;
      const remaining = this.propagate(matchingWitness);
      if (remaining < 0 || (!matchingWitness && !this.connected())) return;
      if (remaining === 0) {
        count++;
        if (count === 1) result.solution = Array.from(this.state);
        return;
      }
      const edge = this.branchEdge();
      const checkpoint = this.state.slice();
      const value = matchingWitness ? matchingWitness[edge] : ON;
      this.state[edge] = value;
      search(matchingWitness);
      if (count === 2 || exhausted) return;
      this.state.set(checkpoint);
      this.state[edge] = 1 - value;
      search(undefined);
    };
    search(witness);
    result.status = exhausted ? 'unknown' : ['none', 'unique', 'multiple'][count];
    return result;
  }

  hint(black, marks, solution) {
    const wrong = marks.findIndex((value, e) => value !== UNKNOWN && value !== solution[e]);
    if (wrong >= 0) return { edge: wrong, value: UNKNOWN, kind: 'conflict' };
    if (!this.initialize(black, marks)) return null;
    const step = this.propagate(undefined, true);
    if (typeof step === 'object') return step;
    if (step <= 0) return null;
    const initial = this.state.slice();
    if (this.forceAlternating(solution)) {
      let edge = initial.findIndex((value, e) => value === UNKNOWN && this.state[e] === ON);
      if (edge < 0) edge = initial.findIndex((value, e) => value === UNKNOWN && this.state[e] === OFF);
      return { edge, value: this.state[edge], kind: 'parity' };
    }
    const edge = initial.findIndex((value, e) => value === UNKNOWN && solution[e] === ON);
    return edge < 0 ? null : { edge, value: ON, kind: 'solution' };
  }
}
