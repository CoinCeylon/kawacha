/** Loads the Cardano engine on demand: shim first, then Mesh. */
export async function loadEngine() {
  await import('./shim');
  return import('./engine');
}
