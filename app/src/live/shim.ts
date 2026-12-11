// Node globals Mesh expects in the browser. Imported (and evaluated) before any Mesh module.
import { Buffer } from 'buffer';
import process from 'process';

const g = globalThis as unknown as { Buffer?: unknown; process?: unknown; global?: unknown };
g.Buffer ??= Buffer;
g.process ??= process;
g.global ??= globalThis;
