import { ConvexHttpClient } from 'convex/browser';
import { api } from '../../convex/_generated/api';

// The local backend answers before its functions are pushed. Wait for a real query.
export default async function ready() {
  if (process.env.TUTORPEN_TEST_URL) return;
  const client = new ConvexHttpClient('http://127.0.0.1:3210');
  for (let attempt = 0; attempt < 120; attempt++) {
    try {
      await client.query(api.worksheets.stack, {});
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
  throw new Error('Convex functions were not ready after two minutes.');
}
