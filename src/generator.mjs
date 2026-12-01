import { makeGrid, Solver } from './solver.mjs';

export const SIZES = [10, 12, 15, 20];
const targets = { 10: 12, 12: 18, 15: 29, 20: 52 };

function seededRandom(seed) {
  let state = 2166136261;
  for (const char of seed) state = Math.imul(state ^ char.codePointAt(0), 16777619);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let x = Math.imul(state ^ state >>> 15, state | 1);
    x ^= x + Math.imul(x ^ x >>> 7, x | 61);
    return ((x ^ x >>> 14) >>> 0) / 4294967296;
  };
}

class Cycle {
  constructor(grid, random, starter) {
    this.grid = grid;
    this.edges = new Uint8Array(grid.edgeCount);
    this.degree = new Uint8Array(grid.count);
    this.black = new Uint8Array(grid.count).fill(1);
    this.blackCount = grid.count;

    if (starter) {
      this.restore(starter);
      return;
    }
    const { size, incident, squares } = grid;
    const height = size - size % 2, path = [];
    for (let col = 0; col < size; col++) path.push(col);
    for (let row = 1; row < height; row++) {
      for (let col = 1; col < size; col++) {
        path.push(row * size + (row % 2 ? size - col : col));
      }
    }
    for (let row = height - 1; row > 0; row--) path.push(row * size);
    const rotation = Math.floor(random() * 4);
    const mirror = random() < 0.5;
    for (let i = 0; i < path.length; i++) {
      let row = Math.floor(path[i] / size), col = path[i] % size;
      if (mirror) col = size - 1 - col;
      for (let turn = 0; turn < rotation; turn++) [row, col] = [col, size - 1 - row];
      path[i] = row * size + col;
    }
    for (let i = 0; i < path.length; i++) {
      const from = path[i], delta = path[(i + 1) % path.length] - from;
      const direction = delta === 1 ? 0 : delta === size ? 1 : delta === -1 ? 2 : 3;
      this.toggle(incident[4 * from + direction]);
    }
    if (size % 2) {
      // Extend the cycle over the uncovered strip, two cells at a time.
      for (const square of squares) if (this.mutation(square) === -2) this.apply(square);
    }
  }

  toggle(edge) {
    const { a, b } = this.grid;
    const delta = this.edges[edge] ? -1 : 1;
    this.edges[edge] ^= 1;
    this.updateCell(a[edge], delta);
    this.updateCell(b[edge], delta);
  }

  updateCell(cell, delta) {
    this.degree[cell] += delta;
    const shaded = +(this.degree[cell] === 0);
    this.blackCount += shaded - this.black[cell];
    this.black[cell] = shaded;
  }

  apply(square) {
    for (const edge of square.edges) this.toggle(edge);
  }

  mutation(square) {
    let used = 0, shaded = 0;
    for (const edge of square.edges) used += this.edges[edge];
    for (const cell of square.cells) shaded += this.black[cell];
    if (used === 1 && shaded === 2) return -2;
    if (used === 3 && shaded === 0) return 2;
    if (used === 2 && shaded === 1) return 0;
    return null;
  }

  restore(edges) {
    for (let edge = 0; edge < edges.length; edge++) {
      if (edges[edge] !== this.edges[edge]) this.toggle(edge);
    }
  }
}


function joinQuarters(grid, quarters, random) {
  const local = makeGrid(10);
  const edges = new Uint8Array(grid.edgeCount);
  const { size, incident } = grid;
  for (let q = 0; q < quarters.length; q++) {
    const row = Math.floor(q / 2) * 10, col = (q % 2) * 10;
    quarters[q].solution.forEach((value, e) => {
      if (!value) return;
      const from = local.a[e];
      const mapped = (row + Math.floor(from / 10)) * size + col + from % 10;
      const direction = local.b[e] - from === 1 ? 0 : 1;
      edges[incident[mapped * 4 + direction]] = 1;
    });
  }
  const joins = [
    grid.squares.filter(({ cells }) => cells[0] % size === 9 && cells[0] < size * 9),
    grid.squares.filter(({ cells }) => Math.floor(cells[0] / size) === 9 && cells[0] % size < 9),
    grid.squares.filter(({ cells }) => Math.floor(cells[0] / size) === 9 && cells[0] % size > 9),
    grid.squares.filter(({ cells }) => cells[0] % size === 9 && cells[0] >= size * 10),
  ];
  joins.splice(Math.floor(random() * joins.length), 1);
  for (const seam of joins) {
    const candidates = seam.filter(({ edges: [a, b, c, d] }) =>
      (edges[a] && edges[c]) || (edges[b] && edges[d]));
    if (!candidates.length) return null;
    const square = candidates[Math.floor(random() * candidates.length)];
    for (const edge of square.edges) edges[edge] ^= 1;
  }
  return edges;
}

export function* generate(size, seed, { maxSteps = 300000 } = {}) {
  if (!SIZES.includes(size)) throw new RangeError('Unsupported grid size');
  const random = seededRandom(`v1/${size}/${seed}`);
  const grid = makeGrid(size), solver = new Solver(grid);
  const target = targets[size], maxBlack = target + (size >= 15 ? 4 : 2);
  let starter;
  if (size === 20) {
    const quarters = [];
    for (let q = 0; q < 4; q++) {
      let puzzle, attempt = 0;
      while (!puzzle && attempt < 8) {
        const part = generate(10, `${seed}/quarter/${q}/${attempt++}`, { maxSteps: 45000 });
        let result = part.next();
        while (!result.done) {
          yield { stage: 'starter' };
          result = part.next();
        }
        puzzle = result.value;
      }
      if (!puzzle) break;
      quarters.push(puzzle);
    }
    let lowest = Infinity;
    for (let attempt = 0; quarters.length === 4 && attempt < 64; attempt++) {
      const joined = joinQuarters(grid, quarters, random);
      if (!joined) continue;
      const proposed = new Cycle(grid, random, joined);
      solver.initialize(proposed.black);
      const unknown = solver.propagate(proposed.edges);
      if (unknown >= 0 && unknown < lowest) {
        lowest = unknown;
        starter = joined;
      }
    }
  }
  const cycle = new Cycle(grid, random, starter);
  let score = Infinity, bestScore = Infinity, bestUnknown = Infinity;
  let best, plateau = 0;
  let unique = null, uniqueScore = Infinity, improvementDeadline = Infinity;

  for (let step = 0; step < maxSteps && step <= improvementDeadline; step++) {
    let square, delta;
    for (let tries = 0; tries < 48; tries++) {
      square = grid.squares[Math.floor(random() * grid.squares.length)];
      delta = cycle.mutation(square);
      if (delta !== null && cycle.blackCount + delta <= maxBlack) break;
      square = undefined;
    }
    if (square) {
      cycle.apply(square);
      solver.initialize(cycle.black);
      const unknown = solver.propagate(cycle.edges);
      const count = cycle.blackCount;
      const candidate = unknown + 14 * Math.max(0, count - target) + 2 * Math.max(0, target - count);
      const period = 5500;
      const temperature = 0.55 + 7 * (1 - (step % period) / period);
      if (unknown < 0) throw new Error('Invalid cycle after mutation');

      if (candidate < bestScore) {
        bestScore = candidate;
        best = cycle.edges.slice();
        plateau = step;
      }
      bestUnknown = Math.min(bestUnknown, unknown);
      if (unknown <= 8 && candidate < uniqueScore) {
        const proof = solver.verify(cycle.black, { witness: cycle.edges, maxNodes: 256 });
        if (proof.status === 'unique') {
          unique = { size, seed, black: Array.from(cycle.black), solution: proof.solution,
            blackCount: count, proofNodes: proof.nodes, steps: step + 1 };
          uniqueScore = candidate;
          if (count <= target) return unique;
          improvementDeadline = Math.min(improvementDeadline, step + 2500);
        }
      }

      if (candidate <= score || random() < Math.exp((score - candidate) / temperature)) {
        score = candidate;
      } else {
        cycle.apply(square);
      }
    }
    if (best && step - plateau >= 5500) {
      cycle.restore(best);
      score = bestScore;
      plateau = step;
    }
    if ((step + 1) % 512 === 0) yield { steps: step + 1, bestUnknown };
  }
  return unique;
}
