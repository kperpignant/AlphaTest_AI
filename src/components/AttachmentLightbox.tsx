import { useEffect } from "react";

export function AttachmentLightbox({
  src,
  alt,
  onClose,
}: {
  src: string;
  alt: string;
  onClose: () => void;
}) {
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="lightbox-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={alt}
      onClick={onClose}
    >
      <div
        className="lightbox-content"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="row spread" style={{ marginBottom: "0.75rem" }}>
          <strong>{alt}</strong>
          <button type="button" className="btn ghost" onClick={onClose}>
            Close
          </button>
        </div>
        <img src={src} alt={alt} className="lightbox-image" />
      </div>
    </div>
  );
}
