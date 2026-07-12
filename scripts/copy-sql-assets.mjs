import { cpSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const source = resolve('src/index/sql');
const destination = resolve('dist/index/sql');

mkdirSync(destination, { recursive: true });
cpSync(source, destination, { recursive: true });
