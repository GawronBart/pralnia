/**
 * Suspense fallback. Shown before the language is known (static shell), so it
 * says nothing in words; screen readers get both languages.
 */
export function Loading() {
  return (
    <p className="muted" aria-busy="true" aria-label="Ładowanie... / Loading...">
      ...
    </p>
  );
}
