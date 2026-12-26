/**
 * Gemeinsame Promise-Kette für PixiJS-v8-Application-Lifecycle-Übergänge im selben Tab.
 * Verhindert, dass `releaseGlobalResources: true` mit einem nachfolgenden `app.init()` kollidiert
 * (z. B. beim Wechsel Stadtkarte <-> Minispiel oder unter React StrictMode).
 */
let tail: Promise<void> = Promise.resolve();

export function enqueuePixiLifecycle(task: () => Promise<void>): Promise<void> {
  const next = tail.then(task, task);
  tail = next.catch(() => {
    // Fehler werden beim Aufrufer behandelt; die Kette darf nie blockieren.
  });
  return next;
}
