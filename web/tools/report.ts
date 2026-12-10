// Prints the measurement table for every candidate: npx vite-node tools/report.ts
import { table } from './difficulty';
import { CANDIDATES } from './levels';

for (const c of CANDIDATES) table(c.name, c.rows, c.extra);
