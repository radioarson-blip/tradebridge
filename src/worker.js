import { optimize } from './core/optimizer.js';
self.onmessage = event => {
  try { self.postMessage({ id: event.data.id, result: optimize(event.data.scenario, { comparisonPlan: event.data.comparisonPlan || null }) }); }
  catch (error) { self.postMessage({ id: event.data.id, error: error.message }); }
};
