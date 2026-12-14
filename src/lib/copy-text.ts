/**
 * Puts `text` on the clipboard; false when the browser refuses. Call it straight
 * from a tap. Browsers without navigator.clipboard (older ones, plain http) get
 * the old way: a selected field and the copy command.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Refused (for example in an app's built-in browser): try the old way.
  }
  return copyBySelecting(text);
}

function copyBySelecting(text: string): boolean {
  const focused = document.activeElement;
  const field = document.createElement("textarea");
  field.value = text;
  field.readOnly = true; // no keyboard on a phone
  field.style.cssText = "position:fixed;top:0;left:0;opacity:0;font-size:16px"; // 16px: the iPhone does not zoom in
  document.body.append(field);
  try {
    field.focus({ preventScroll: true });
    field.setSelectionRange(0, text.length); // select() alone does nothing in Safari on the iPhone
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    field.remove();
    if (focused instanceof HTMLElement) focused.focus({ preventScroll: true });
  }
}
