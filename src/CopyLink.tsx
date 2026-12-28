import { useState } from 'react';

/** A link shown in full, with a button to copy it. Some embedded browsers refuse to copy: it can still be selected. */
export function CopyLink({ link, label }: { link: string; label: string }) {
  const [copied, setCopied] = useState<boolean>();
  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }
  return (
    <div className="stack">
      <label>
        {label}
        <input readOnly value={link} onFocus={(event) => event.target.select()} />
      </label>
      <button type="button" className="secondary" onClick={copy}>
        Copier le lien
      </button>
      <p role="status">
        {copied === true && 'Lien copié.'}
        {copied === false && 'Copie impossible : sélectionnez le lien et copiez-le.'}
      </p>
    </div>
  );
}
