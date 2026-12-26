import React, { useEffect, useState } from 'react';
import { apiBlob } from '../api';
import { EmptyState, Icon } from './ui';

function AuthorizedPhoto({ photo, alt }) {
  const [url, setUrl] = useState('');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    let objectUrl = '';
    setUrl('');
    setFailed(false);
    apiBlob(photo.url)
      .then((blob) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [photo.url]);

  if (failed) {
    return (
      <div className="sequence-photo-placeholder">
        <Icon name="broken_image" />
        <span>Image unavailable</span>
      </div>
    );
  }
  if (!url) {
    return (
      <div className="sequence-photo-placeholder">
        <Icon name="photo" />
        <span>Loading photo…</span>
      </div>
    );
  }
  return (
    <a className="sequence-photo-link" href={url} target="_blank" rel="noreferrer" title="Open full-size photo">
      <img className="sequence-photo-image" src={url} alt={alt} loading="lazy" />
    </a>
  );
}

function photoLabel(photo) {
  return photo.step === undefined || photo.step === null ? 'Sequence detail' : `Step ${photo.step}`;
}

export default function SequencePhotoModal({ title, subtitle, sections, emptyMessage, pathHint, onClose }) {
  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const visibleSections = (sections || []).filter((section) => section.items?.length);
  const hasPhotos = visibleSections.length > 0;

  return (
    <div
      className="sequence-modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section className="sequence-modal-panel" role="dialog" aria-modal="true" aria-label={title}>
        <header className="sequence-modal-head">
          <div className="min-w-0">
            <span className="font-mono text-mono-sm uppercase tracking-wider text-dark-on-surface-variant">Sequence photos</span>
            <h3 className="mt-0.5 break-words font-title text-title-lg text-dark-on-surface">{title}</h3>
            {subtitle && <p className="mt-1 font-mono text-mono-sm text-dark-on-surface-variant">{subtitle}</p>}
          </div>
          <button type="button" className="sequence-modal-close" onClick={onClose} aria-label="Close photo viewer">
            <Icon name="close" />
          </button>
        </header>
        <div className="sequence-modal-body">
          {!hasPhotos ? (
            <EmptyState icon="photo_library" title="No photos added yet">
              {emptyMessage || 'Photos for this sequence will appear here once they are added.'}
              {pathHint && <span className="sequence-photo-path">{pathHint}</span>}
            </EmptyState>
          ) : (
            <div className="sequence-photo-sections">
              {visibleSections.map((section) => (
                <section className="sequence-photo-section" key={section.label}>
                  <div className="sequence-photo-section-head">
                    <h4 className="font-body text-label-lg font-semibold text-dark-on-surface">{section.label}</h4>
                    <span className="font-mono text-mono-sm tabular-nums text-dark-on-surface-variant">{section.items.length}</span>
                  </div>
                  <div className="sequence-photo-grid">
                    {section.items.map((photo) => (
                      <figure className="sequence-photo-card" key={photo.url}>
                        <AuthorizedPhoto photo={photo} alt={`${title} — ${photoLabel(photo)}`} />
                        <figcaption className="sequence-photo-caption">
                          <strong className="font-body text-label-lg text-dark-on-surface">{photoLabel(photo)}</strong>
                          <span className="truncate font-mono text-[10px] text-dark-on-surface-variant" title={photo.name}>{photo.name}</span>
                        </figcaption>
                      </figure>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
