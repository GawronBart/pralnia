// Used only inside client components (no "use client" entry of its own, so it
// can take a plain callback prop).
import { useEffect, useId, useRef, useState } from "react";
import { compressPhoto } from "@/lib/compress-photo";
import type { Dictionary } from "@/i18n/dictionaries/pl";

/**
 * Camera-only photo picker. `capture` makes Android and iOS open the camera
 * directly (no gallery); on desktop browsers it falls back to a file dialog.
 */
export function PhotoCapture({
  t,
  label,
  hideLabel = false,
  hint,
  onPhoto,
}: {
  t: Dictionary["photo"];
  label: string;
  /** Keep the label for screen readers only. */
  hideLabel?: boolean;
  hint?: string;
  onPhoto: (photo: Blob | null) => void;
}) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview);
  }, [preview]);

  async function handleChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const photo = await compressPhoto(file);
      setPreview(URL.createObjectURL(photo));
      onPhoto(photo);
    } catch {
      setError(t.readError);
      onPhoto(null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      <label htmlFor={inputId} className={hideLabel ? "sr-only" : "text-sm font-medium"}>
        {label}
      </label>
      {hint && <p className="muted text-xs">{hint}</p>}
      <input
        ref={inputRef}
        id={inputId}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleChange}
        className="sr-only"
        data-testid="photo-input"
      />
      {preview ? (
        <div className="space-y-2">
          {/* eslint-disable-next-line @next/next/no-img-element -- local blob preview */}
          <img src={preview} alt={t.previewAlt} className="max-h-72 w-full rounded-[10px] object-cover" />
          <button type="button" className="btn-small" onClick={() => inputRef.current?.click()}>
            {t.retake}
          </button>
        </div>
      ) : (
        <button
          type="button"
          className="btn-secondary w-full"
          onClick={() => inputRef.current?.click()}
          disabled={busy}
        >
          {busy ? t.preparing : t.take}
        </button>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}
