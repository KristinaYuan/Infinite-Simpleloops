import { generate } from './generator.mjs';

self.onmessage = ({ data: { size, seeds } }) => {
  try {
    for (const [index, seed] of seeds.entries()) {
      const search = generate(size, seed);
      let result = search.next(), lastUpdate = 0;
      while (!result.done) {
        const now = performance.now();
        if (now - lastUpdate > 200) {
          self.postMessage({ type: 'progress', attempt: index + 1, ...result.value });
          lastUpdate = now;
        }
        result = search.next();
      }
      if (result.value) {
        self.postMessage({ type: 'puzzle', puzzle: result.value });
        return;
      }
    }
    self.postMessage({ type: 'exhausted' });
  } catch (error) {
    self.postMessage({ type: 'error', message: error.message });
  }
};
