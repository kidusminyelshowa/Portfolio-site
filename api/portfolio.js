/* Public read endpoint for portfolio projects managed via /team.
   Returns { projects: [...], source: 'storage' } once projects have been saved/imported,
   or { projects: null, source: 'default' } so the site keeps using its bundled JSON files. */
import { json, failure } from './_lib.js';
import { readPortfolioDoc } from './_portfolio.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') return json(res, 405, { error: 'Method not allowed' });
  try {
    const doc = await readPortfolioDoc();
    res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300');
    if (!doc.initialized) {
      return json(res, 200, { projects: null, source: 'default' });
    }
    return json(res, 200, {
      projects: doc.projects,
      updatedAt: doc.updatedAt,
      source: 'storage',
    });
  } catch (e) {
    const [status, error] = failure(e);
    return json(res, status, { error });
  }
}
