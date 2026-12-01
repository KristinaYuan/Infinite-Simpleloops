import { generate, SIZES } from '../src/generator.mjs';
import { inspectLoop, makeGrid, Solver } from '../src/solver.mjs';

const samples = Number(process.argv[2] ?? 5);
if (!Number.isInteger(samples) || samples < 1) throw new RangeError('样本数须为正整数');

for (const size of SIZES) {
  const grid = makeGrid(size);
  const solver = new Solver(grid);
  for (let sample = 0; sample < samples; sample++) {
    const seed = `benchmark-${sample}`, started = performance.now();
    const search = generate(size, seed);
    let result;
    do result = search.next(); while (!result.done);
    const puzzle = result.value, ms = Math.round(performance.now() - started);
    if (!puzzle) {
      console.log(JSON.stringify({ size, seed, ms, status: 'exhausted' }));
      continue;
    }
    const proof = solver.verify(puzzle.black, { witness: puzzle.solution });
    if (proof.status !== 'unique' || !inspectLoop(grid, puzzle.black, puzzle.solution).solved) {
      throw new Error(`Verification failed for ${size}/${seed}`);
    }
    console.log(JSON.stringify({ size, seed, ms, black: puzzle.blackCount,
      steps: puzzle.steps, nodes: proof.nodes, status: proof.status }));
  }
}
