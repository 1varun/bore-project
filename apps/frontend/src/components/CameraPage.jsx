import React, { useEffect, useRef, useState } from 'react';
import { api, responseData } from '../api';
import { Alert, EmptyState, Icon, LoadingState, StatusPill } from './ui';
import { useCameraLive, useCameraSnapshot } from '../hooks/useCameraLive';

function CameraTile({ camera, onEnlarge }) {
  const snapshot = useCameraSnapshot(camera.camera_id, 4000);
  const offline = !snapshot.url && !snapshot.loading;
  const statusKind = snapshot.url ? 'info' : offline ? 'bad' : 'unknown';
  const statusLabel = snapshot.url ? 'SNAPSHOT' : offline ? 'OFFLINE' : 'LOADING';
  return (
    <article className="camera-tile">
      <header className="camera-tile-head">
        <div className="min-w-0">
          <h3 className="truncate font-title text-title-md text-dark-on-surface">{camera.name}</h3>
          <p className="font-mono text-mono-sm text-dark-on-surface-variant">{camera.ip}</p>
        </div>
        <StatusPill kind={statusKind}>{statusLabel}</StatusPill>
      </header>
      <div className={`camera-view ${offline ? 'camera-view-offline' : ''}`}>
        {snapshot.url ? (
          <img
            src={snapshot.url}
            alt={`${camera.name} camera snapshot`}
            draggable="false"
            decoding="async"
          />
        ) : (
          <div className="camera-placeholder">
            <Icon name={offline ? 'videocam_off' : 'videocam'} className="text-title-lg" />
            <span>{snapshot.loading ? 'Loading camera snapshot…' : snapshot.error || 'Camera snapshot unavailable'}</span>
          </div>
        )}
        <button
          type="button"
          className="camera-expand-button"
          onClick={() => onEnlarge(camera)}
          aria-label={`Open live view for ${camera.name}`}
          title="Open live view"
        >
          <Icon name="open_in_full" />
          <span>Live View</span>
        </button>
      </div>
      <footer className="camera-tile-foot">
        <span>
          {snapshot.loading && !snapshot.url
            ? 'Loading snapshot…'
            : snapshot.error ? 'Snapshot refresh delayed — retrying' : 'Snapshot refreshes every 4s'}
        </span>
        <span className={snapshot.error ? 'text-error' : ''}>
          {snapshot.loading && !snapshot.url ? 'Loading' : snapshot.error ? 'Retrying' : 'Snapshot'}
        </span>
      </footer>
    </article>
  );
}

function CameraLightbox({ camera, onClose }) {
  const panelRef = useRef(null);
  const { url, status, error, connectedAt, retry } = useCameraLive(camera.camera_id, 'high');
  const snapshot = useCameraSnapshot(camera.camera_id);
  const offline = status === 'error';
  const imageUrl = url || snapshot.url;
  const showingSnapshot = Boolean(snapshot.url && !url);
  const statusKind = offline ? (snapshot.url ? 'warn' : 'bad') : status === 'live' ? 'good' : showingSnapshot ? 'info' : 'unknown';
  const statusLabel = status === 'live' ? 'LIVE' : offline ? (snapshot.url ? 'SNAPSHOT' : 'OFFLINE') : showingSnapshot ? 'SNAPSHOT' : 'CONNECTING';

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  const openFullscreen = () => {
    const panel = panelRef.current;
    if (!panel?.requestFullscreen) return;
    panel.requestFullscreen().catch(() => {});
  };

  return (
    <div
      className="camera-lightbox-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        ref={panelRef}
        className="camera-lightbox-panel"
        role="dialog"
        aria-modal="true"
        aria-label={`${camera.name} enlarged live camera view`}
      >
        <header className="camera-lightbox-head">
          <div className="min-w-0">
            <span className="font-mono text-mono-sm uppercase tracking-wider text-dark-on-surface-variant">Live camera · {camera.ip}</span>
            <h2 className="mt-0.5 truncate font-title text-title-lg text-dark-on-surface">{camera.name}</h2>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <StatusPill kind={statusKind}>{statusLabel}</StatusPill>
            <button type="button" className="camera-lightbox-button" onClick={openFullscreen} title="Full screen" aria-label="Full screen camera view">
              <Icon name="fullscreen" />
            </button>
            <button type="button" className="camera-lightbox-button" onClick={onClose} title="Close" aria-label="Close enlarged camera view">
              <Icon name="close" />
            </button>
          </div>
        </header>
        <div className="camera-lightbox-view">
          {imageUrl ? (
            <img
              key={imageUrl}
              src={imageUrl}
              alt={url ? `${camera.name} enlarged live camera view` : `${camera.name} enlarged camera snapshot`}
              draggable="false"
              decoding="async"
            />
          ) : (
            <div className="camera-placeholder">
              <Icon name={offline ? 'videocam_off' : 'videocam'} />
              <span>{snapshot.loading ? 'Loading camera snapshot…' : offline ? (snapshot.error || error || 'Camera unavailable') : 'Starting live stream…'}</span>
            </div>
          )}
          {showingSnapshot && (
            <div className="camera-lightbox-snapshot-note">
              {offline ? 'Snapshot · live stream retrying' : 'Snapshot · connecting live stream…'}
            </div>
          )}
          {status === 'connecting' && url && <div className="camera-connecting-overlay">Connecting live stream…</div>}
          {offline && !showingSnapshot && (
            <div className="camera-lightbox-error">
              <span>{error || 'Live stream unavailable'}</span>
              <button type="button" className="camera-lightbox-retry" onClick={retry}>Retry now</button>
            </div>
          )}
        </div>
        <footer className="camera-lightbox-foot">
          <span>{status === 'live' && connectedAt ? `Live since ${connectedAt.toLocaleTimeString('en-GB', { hour12: false })}` : showingSnapshot ? (offline ? 'Snapshot · live stream retrying' : 'Snapshot · connecting live stream…') : offline ? 'Stream interrupted' : 'Connecting to camera…'}</span>
          <span>{status === 'live' ? 'Live MJPEG · 3 fps · enlarged view' : 'RTSP live source'}</span>
        </footer>
      </section>
    </div>
  );
}

export default function CameraPage({ user }) {
  const [cameras, setCameras] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [enlargedCamera, setEnlargedCamera] = useState(null);

  useEffect(() => {
    if (!user) {
      setCameras([]);
      setLoading(false);
      return undefined;
    }
    let active = true;
    setLoading(true);
    setError('');
    api('/api/cameras')
      .then((result) => {
        if (!active) return;
        setCameras(Array.isArray(responseData(result)) ? responseData(result) : []);
      })
      .catch((loadError) => {
        if (active) setError(loadError.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [user]);

  if (!user) {
    return (
      <EmptyState icon="videocam" title="Camera Feed">
        Sign in to view the rig camera feeds.
      </EmptyState>
    );
  }

  return (
    <section className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="inline-flex shrink-0 items-center justify-center rounded border border-dark-outline bg-dark-surface-container-high p-2 text-dark-primary">
            <Icon name="videocam" />
          </span>
          <div className="min-w-0">
            <h2 className="font-title text-title-lg text-dark-on-surface">Rig Camera Views</h2>
            <p className="font-mono text-mono-sm text-dark-on-surface-variant">
              {cameras.length || 8} cameras · snapshots refresh every 4s · select Live View for live full-screen view
            </p>
          </div>
        </div>
        <StatusPill kind={error ? 'bad' : cameras.length ? 'info' : 'unknown'}>
          {error ? 'CAMERA API OFFLINE' : cameras.length ? 'SNAPSHOT WALL' : 'CONNECTING'}
        </StatusPill>
      </div>

      {error && (
        <Alert kind="error">
          Could not load camera list: {error}
        </Alert>
      )}

      {loading ? (
        <LoadingState label="Loading live camera streams…" />
      ) : cameras.length ? (
        <div className="camera-grid">
          {cameras.map((camera, index) => (
            <CameraTile
              key={camera.camera_id}
              camera={camera}
              index={index}
              onEnlarge={setEnlargedCamera}
            />
          ))}
        </div>
      ) : (
        !error && <EmptyState icon="videocam" title="No cameras configured" />
      )}

      {enlargedCamera && (
        <CameraLightbox camera={enlargedCamera} onClose={() => setEnlargedCamera(null)} />
      )}
    </section>
  );
}
