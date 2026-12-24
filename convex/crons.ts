import { cronJobs } from 'convex/server';
import { internal } from './_generated/api';

const crons = cronJobs();
crons.interval('purge old uploads', { hours: 1 }, internal.store.purge, {});
export default crons;
