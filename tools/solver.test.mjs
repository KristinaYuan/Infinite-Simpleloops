import assert from 'node:assert/strict';
import test from 'node:test';
import { makeGrid, inspectLoop, Solver, ON, OFF, UNKNOWN } from '../src/solver.mjs';
import { generate } from '../src/generator.mjs';
import firstPuzzle from '../src/first-puzzle.mjs';

test('matches brute-force cycle counts on every 4×4 shading pattern', () => {
  const size = 4;
  const grid = makeGrid(size);
  const limit = 1 << grid.count;
  const counts = new Uint16Array(limit);
  const witnesses = new Map();
  const neighbors = grid.cells.map((cell) => Array.from(
    grid.neighbors.slice(cell * 4, cell * 4 + 4)).filter((next) => next >= 0));
  const connections = new Map();
  grid.a.forEach((a, e) => {
    const b = grid.b[e];
    connections.set(a * grid.count + b, e);
    connections.set(b * grid.count + a, e);
  });

  // Enumerate each geometric cycle once, starting at its smallest cell.
  const path = [];
  function visit(start, tail, mask) {
    for (const next of neighbors[tail]) {
      if (next === start && path.length >= 4 && path[1] < tail) {
        counts[mask]++;
        if (witnesses.has(mask)) continue;
        const witness = new Uint8Array(grid.edgeCount);
        for (let i = 0; i < path.length; i++) {
          const key = path[i] * grid.count + path[(i + 1) % path.length];
          witness[connections.get(key)] = 1;
        }
        witnesses.set(mask, witness);
      } else if (next > start && !(mask & (1 << next))) {
        path.push(next);
        visit(start, next, mask | (1 << next));
        path.pop();
      }
    }
  }
  for (const start of grid.cells) {
    path.push(start);
    visit(start, start, 1 << start);
    path.pop();
  }

  const solver = new Solver(grid);
  for (let mask = 0; mask < limit; mask++) {
    const black = grid.cells.map((cell) => +(0 === (mask & (1 << cell))));
    const expected = ['none', 'unique', 'multiple'][Math.min(2, counts[mask])];
    assert.equal(solver.verify(black).status, expected, `mask ${mask}`);
    const witness = witnesses.get(mask);
    if (witness) assert.equal(solver.verify(black, { witness }).status, expected, `witness for mask ${mask}`);
  }
});

test('exhausting a search budget never certifies uniqueness', () => {
  const grid = makeGrid(4);
  const black = grid.cells.map(() => 0);
  assert.equal(new Solver(grid).verify(black, { maxNodes: 1 }).status, 'unknown');
});

test('drawn components join and split according to the connecting mark', () => {
  const grid = makeGrid(4);
  const black = grid.cells.map(() => 0);
  const marks = Array(grid.edgeCount).fill(UNKNOWN);
  marks[grid.incident[0]] = marks[grid.incident[8]] = ON;
  const bridge = grid.incident[4];
  marks[bridge] = OFF;
  assert.deepEqual(inspectLoop(grid, black, marks).components, [[0, 1], [2, 3]]);
  marks[bridge] = ON;
  assert.deepEqual(inspectLoop(grid, black, marks).components, [[0, 1, 2, 3]]);
  marks[bridge] = UNKNOWN;
  assert.deepEqual(inspectLoop(grid, black, marks).components, [[0, 1], [2, 3]]);
});

test('the opening puzzle is reproducible and has one solution', () => {
  const { size, seed, black, solution } = firstPuzzle;
  const grid = makeGrid(size);
  const search = generate(size, seed);
  let result;
  do result = search.next(); while (!result.done);
  assert.deepEqual(result.value, firstPuzzle);
  assert.equal(inspectLoop(grid, black, solution).solved, true);
  assert.equal(new Solver(grid).verify(black).status, 'unique');
});

test('hints skip unused edges at filled cells and show the final line', () => {
  const { size, black, solution } = firstPuzzle;
  const solver = new Solver(makeGrid(size));
  const lastLine = solution.lastIndexOf(ON);
  const marks = solution.map((value, edge) => value === ON && edge !== lastLine ? ON : UNKNOWN);
  const hint = solver.hint(black, marks, solution);
  assert.equal(hint.edge, lastLine);
  assert.equal(hint.value, ON);
  assert.equal(marks[lastLine], UNKNOWN);
  assert.equal(marks.includes(OFF), false);
  marks[lastLine] = ON;
  assert.equal(solver.hint(black, marks, solution), null);
});

test('hints silently exclude an open square and still explain a longer subloop', () => {
  const grid = makeGrid(8);
  const solver = new Solver(grid);
  const black = grid.cells.map(() => 0);
  const edgeBetween = (a, b) => grid.a.findIndex((cell, edge) =>
    cell === Math.min(a, b) && grid.b[edge] === Math.max(a, b));
  const closingEdge = edgeBetween(18, 26);
  const corners = [[1, 0, 8], [6, 7, 15], [48, 56, 57], [55, 63, 62]];
  const closePath = (path) => {
    const marks = Array(grid.edgeCount).fill(UNKNOWN);
    for (const cells of [...corners, path]) {
      for (let i = 1; i < cells.length; i++) marks[edgeBetween(cells[i - 1], cells[i])] = ON;
    }
    assert.equal(solver.initialize(black, marks), true);
    return solver.propagate(undefined, true);
  };
  assert.equal(typeof closePath([18, 19, 27, 26]), 'number');
  assert.equal(solver.state[closingEdge], OFF);
  assert.deepEqual(closePath([18, 19, 20, 28, 27, 26]),
    { edge: closingEdge, value: OFF, kind: 'subloop' });
});
