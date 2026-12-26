import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api, responseData } from '../api';
import { Icon } from './ui';
import SensorModelViewer from './SensorModelViewer';
import { isPrivilegedAdmin } from '../lib/privilegedAdmin';
import './SensorFinderPage.css';

function modelNameFromFile(filename) {
  return String(filename || '')
    .replace(/\.glb$/i, '')
    .replace(/[_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function defaultModelId(models) {
  if (!Array.isArray(models) || !models.length) return null;
  // Open on Drawworks by default when it is available.
  const drawworks = models.find((model) => String(model.name || '').trim().toLowerCase() === 'drawworks');
  if (drawworks) return drawworks.id;
  return [...models].sort((left, right) => (
    (Number(left.file_size) || Number.POSITIVE_INFINITY)
    - (Number(right.file_size) || Number.POSITIVE_INFINITY)
  ))[0].id;
}

export default function SensorFinderPage({ user }) {
  const isAdmin = user?.role === 'admin';
  const canEdit = isPrivilegedAdmin(user);
  const [models, setModels] = useState([]);
  const [sensors, setSensors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [activeModelId, setActiveModelId] = useState(null);
  const [selectedSensorId, setSelectedSensorId] = useState(null);
  const [focusNonce, setFocusNonce] = useState(0);
  const [search, setSearch] = useState('');
  const [placing, setPlacing] = useState(false);
  const [placingSensor, setPlacingSensor] = useState(null);
  const [libraryCollapsed, setLibraryCollapsed] = useState(false);
  const [pendingPoint, setPendingPoint] = useState(null);
  const [sensorDialog, setSensorDialog] = useState(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [upload, setUpload] = useState({ name: '', description: '', file: null, error: '', saving: false });
  const [toast, setToast] = useState(null);
  const [deletingModelId, setDeletingModelId] = useState(null);

  const loadCatalog = useCallback(async () => {
    setLoadError('');
    try {
      const result = await api('/api/sensor-locator/catalog');
      const data = responseData(result);
      const nextModels = Array.isArray(data?.models) ? data.models : [];
      const nextSensors = Array.isArray(data?.sensors) ? data.sensors : [];
      setModels(nextModels);
      setSensors(nextSensors);
      setActiveModelId((current) => (
        current !== null && nextModels.some((model) => model.id === current)
          ? current
          : defaultModelId(nextModels)
      ));
    } catch (error) {
      setLoadError(error.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadCatalog(); }, [loadCatalog]);
  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(null), 4600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const activeModel = useMemo(
    () => models.find((model) => model.id === activeModelId) || null,
    [models, activeModelId],
  );
  const sensorCounts = useMemo(() => {
    const counts = new Map();
    sensors.forEach((sensor) => {
      if (!isAdmin && sensor.placed === false) return;
      counts.set(sensor.equipment_model_id, (counts.get(sensor.equipment_model_id) || 0) + 1);
    });
    return counts;
  }, [sensors, isAdmin]);
  const modelSensors = useMemo(
    () => sensors.filter((sensor) => sensor.equipment_model_id === activeModelId && (isAdmin || sensor.placed !== false)),
    [sensors, activeModelId, isAdmin],
  );
  const placedModelSensors = useMemo(
    () => modelSensors.filter((sensor) => sensor.placed !== false),
    [modelSensors],
  );
  const visibleSensors = useMemo(() => {
    const query = search.trim().toLowerCase();
    return modelSensors
      .filter((sensor) => {
        if (!query) return true;
        return [sensor.name, sensor.sensor_tag, sensor.description]
          .filter(Boolean)
          .some((value) => String(value).toLowerCase().includes(query));
      })
      .sort((left, right) => String(left.name).localeCompare(String(right.name)));
  }, [modelSensors, search]);
  const selectedSensor = useMemo(
    () => sensors.find((sensor) => sensor.id === selectedSensorId) || null,
    [sensors, selectedSensorId],
  );

  const cancelPlacement = () => {
    setPlacing(false);
    setPlacingSensor(null);
    setPendingPoint(null);
    setSensorDialog(null);
  };

  const selectModel = (modelId) => {
    if (modelId === activeModelId) return;
    setActiveModelId(modelId);
    setSelectedSensorId(null);
    setSearch('');
    cancelPlacement();
  };

  const beginPlacement = () => {
    if (!canEdit || !activeModel) return;
    setSelectedSensorId(null);
    setPlacingSensor(null);
    setPendingPoint(null);
    setPlacing(true);
  };

  const beginPlacementForSensor = (sensor) => {
    if (!canEdit || !activeModel || !sensor) return;
    setSelectedSensorId(null);
    setPlacingSensor(sensor);
    setPendingPoint(null);
    setPlacing(true);
  };

  const handleSurfacePick = (point) => {
    if (!canEdit || !activeModel) return;
    setPendingPoint(point);
    setPlacing(false);
    if (placingSensor) {
      setSensorDialog({
        tag: placingSensor.sensor_tag || '',
        name: placingSensor.name || '',
        notes: placingSensor.description || '',
        error: '',
        saving: false,
        sensorId: placingSensor.id,
      });
    } else {
      setSensorDialog({ tag: '', name: '', notes: '', error: '', saving: false });
    }
  };

  const handleSelectSensor = (sensorId) => {
    const sensor = sensors.find((item) => item.id === sensorId);
    if (!sensor) return;
    if (sensor.placed === false) {
      beginPlacementForSensor(sensor);
      return;
    }
    cancelPlacement();
    if (selectedSensorId === sensorId) {
      setSelectedSensorId(null);
      return;
    }
    setSelectedSensorId(sensorId);
    setFocusNonce((value) => value + 1);
  };

  const saveSensor = async (event) => {
    event.preventDefault();
    if (!sensorDialog || !pendingPoint || !activeModelId) return;
    const sensorTag = sensorDialog.tag.trim();
    const name = sensorDialog.name.trim();
    if (!sensorTag || !name) {
      setSensorDialog((current) => current ? { ...current, error: 'Enter both the sensor name and tag / ID.' } : current);
      return;
    }
    setSensorDialog((current) => current ? { ...current, saving: true, error: '' } : current);
    try {
      const placedExistingId = sensorDialog.sensorId || null;
      const payload = {
        sensor_tag: sensorTag,
        name,
        description: sensorDialog.notes.trim(),
        x: pendingPoint.x,
        y: pendingPoint.y,
        z: pendingPoint.z,
      };
      if (placedExistingId) payload.place = true;
      const result = await api(
        placedExistingId
          ? `/api/sensor-locator/sensors/${placedExistingId}`
          : `/api/sensor-locator/models/${activeModelId}/sensors`,
        { method: placedExistingId ? 'PATCH' : 'POST', body: JSON.stringify(payload) },
      );
      const saved = responseData(result)?.sensor;
      if (!saved) throw new Error('The server did not return the saved sensor.');
      setSensors((current) => (
        placedExistingId
          ? current.map((item) => (item.id === saved.id ? saved : item))
          : [...current, saved]
      ));
      setSelectedSensorId(saved.id);
      setFocusNonce((value) => value + 1);
      setSearch('');
      setPlacingSensor(null);
      setPendingPoint(null);
      setSensorDialog(null);
      setToast({
        kind: 'success',
        message: placedExistingId
          ? `Sensor “${saved.name}” was placed on ${activeModel?.name || 'the equipment'}.`
          : `Sensor “${saved.name}” was marked on ${activeModel?.name || 'the equipment'}.`,
      });
    } catch (error) {
      setSensorDialog((current) => current ? { ...current, saving: false, error: error.message } : current);
    }
  };

  const deleteSensor = async (sensor) => {
    if (!canEdit) return;
    if (!window.confirm(`Delete sensor “${sensor.name}” (${sensor.sensor_tag})? This cannot be undone.`)) return;
    try {
      await api(`/api/sensor-locator/sensors/${sensor.id}`, { method: 'DELETE' });
      setSensors((current) => current.filter((item) => item.id !== sensor.id));
      if (selectedSensorId === sensor.id) setSelectedSensorId(null);
      if (placingSensor?.id === sensor.id) cancelPlacement();
      setToast({ kind: 'success', message: `Removed sensor “${sensor.name}”.` });
    } catch (error) {
      setToast({ kind: 'error', message: error.message });
    }
  };

  const deleteModel = async (modelToDelete) => {
    if (!canEdit || deletingModelId !== null) return;
    const confirmed = window.confirm(
      `Delete equipment model “${modelToDelete.name}”?\n\nThis permanently deletes its 3D file and all sensors marked on it. This cannot be undone.`,
    );
    if (!confirmed) return;
    setDeletingModelId(modelToDelete.id);
    try {
      const result = await api(`/api/sensor-locator/models/${modelToDelete.id}`, { method: 'DELETE' });
      const deletedSensors = Number(responseData(result)?.deleted_sensors) || 0;
      const remaining = models.filter((model) => model.id !== modelToDelete.id);
      setModels(remaining);
      setSensors((current) => current.filter((sensor) => sensor.equipment_model_id !== modelToDelete.id));
      if (activeModelId === modelToDelete.id) {
        setActiveModelId(defaultModelId(remaining));
        setSelectedSensorId(null);
        setSearch('');
        cancelPlacement();
      } else if (selectedSensor?.equipment_model_id === modelToDelete.id) {
        setSelectedSensorId(null);
      }
      setToast({
        kind: 'success',
        message: `Deleted equipment “${modelToDelete.name}”${deletedSensors ? ` and ${deletedSensors} sensor${deletedSensors === 1 ? '' : 's'}` : ''}.`,
      });
    } catch (error) {
      setToast({ kind: 'error', message: error.message });
    } finally {
      setDeletingModelId(null);
    }
  };

  const submitUpload = async (event) => {
    event.preventDefault();
    if (upload.saving) return;
    if (!upload.file) {
      setUpload((current) => ({ ...current, error: 'Choose a .glb equipment model file.' }));
      return;
    }
    if (!/\.glb$/i.test(upload.file.name)) {
      setUpload((current) => ({ ...current, error: 'Only binary glTF (.glb) equipment models are supported.' }));
      return;
    }
    if (upload.file.size > 160 * 1024 * 1024) {
      setUpload((current) => ({ ...current, error: 'The GLB file must be 160 MB or smaller.' }));
      return;
    }
    const name = upload.name.trim() || modelNameFromFile(upload.file.name);
    if (!name) {
      setUpload((current) => ({ ...current, error: 'Give the equipment model a name.' }));
      return;
    }
    setUpload((current) => ({ ...current, saving: true, error: '' }));
    try {
      const form = new FormData();
      form.append('file', upload.file);
      form.append('name', name);
      form.append('description', upload.description.trim());
      const result = await api('/api/sensor-locator/models', { method: 'POST', body: form });
      const savedModel = responseData(result)?.model;
      if (!savedModel) throw new Error('The server did not return the uploaded model.');
      setModels((current) => [...current, savedModel]);
      setActiveModelId(savedModel.id);
      setSelectedSensorId(null);
      setSearch('');
      cancelPlacement();
      setUploadOpen(false);
      setUpload({ name: '', description: '', file: null, error: '', saving: false });
      setToast({ kind: 'success', message: `Equipment “${savedModel.name}” was added.` });
    } catch (error) {
      setUpload((current) => ({ ...current, saving: false, error: error.message }));
    }
  };

  if (loading) {
    return (
      <div className="sf-page sf-page-state">
        <span className="sf-spinner" aria-hidden="true" />
        <span>Loading 3D Sensor Finder…</span>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="sf-page sf-page-state">
        <strong>Could not load equipment data</strong>
        <span>{loadError}</span>
        <button type="button" className="sf-btn sf-btn--primary" onClick={() => { setLoading(true); loadCatalog(); }}>
          Try again
        </button>
      </div>
    );
  }

  return (
    <div className="sf-page">
      <div className="sf-toolbar">
        <div className="sf-tabs" role="tablist" aria-label="Equipment models">
          {models.map((model) => (
            <button
              key={model.id}
              type="button"
              role="tab"
              aria-selected={model.id === activeModelId}
              className={`sf-tab ${model.id === activeModelId ? 'is-active' : ''}`}
              onClick={() => selectModel(model.id)}
            >
              <span>{model.name}</span>
              <span className="sf-tab-count">{sensorCounts.get(model.id) || 0}</span>
            </button>
          ))}
        </div>
        {canEdit && (
          <button type="button" className="sf-btn sf-btn--primary" onClick={() => setUploadOpen(true)}>
            <Icon name="add" />
            <span>Add equipment model</span>
          </button>
        )}
      </div>

      {!activeModel ? (
        <div className="sf-empty-state">
          <span className="sf-empty-icon"><Icon name="view_in_ar" /></span>
          <strong>No equipment models yet</strong>
          <p>
            {canEdit
              ? 'Upload a self-contained .glb file to show the equipment in 3D and mark sensor locations on it.'
              : 'Once an administrator uploads an equipment model and marks sensor locations, they will appear here.'}
          </p>
          {canEdit && (
            <button type="button" className="sf-btn sf-btn--primary" onClick={() => setUploadOpen(true)}>
              <Icon name="add" />
              Add equipment model
            </button>
          )}
        </div>
      ) : (
        <div className={`sf-layout ${libraryCollapsed ? 'is-library-collapsed' : ''}`}>
          <aside id="sf-sensor-list" className="sf-library" aria-label="Sensor list">
            <div className="sf-library-head">
              <div>
                <h2>Sensors</h2>
                <p>{activeModel.name}{activeModel.description ? ` — ${activeModel.description}` : ''}</p>
              </div>
              <span className="sf-count">{modelSensors.length}</span>
            </div>
            <div className="sf-search">
              <Icon name="search" />
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search by name, tag or notes…"
                aria-label="Search sensors"
              />
              {search && (
                <button type="button" className="sf-search-clear" onClick={() => setSearch('')} aria-label="Clear search">
                  <Icon name="close" />
                </button>
              )}
            </div>

            <div className="sf-list">
              {visibleSensors.map((sensor) => {
                const active = sensor.id === selectedSensorId;
                return (
                  <div key={sensor.id} className={`sf-row-wrap ${active ? 'is-selected' : ''}`}>
                    <button
                      type="button"
                      className="sf-row"
                      aria-pressed={active}
                      onClick={() => handleSelectSensor(sensor.id)}
                    >
                      <span className="sf-row-title">{sensor.name}</span>
                      {sensor.placed === false && <span className="sf-row-status">Unplaced</span>}
                      <code>{sensor.sensor_tag}</code>
                      {sensor.description && <span className="sf-row-notes">{sensor.description}</span>}
                    </button>
                    {canEdit && sensor.placed === false && (
                      <button
                        type="button"
                        className="sf-row-place"
                        title="Place this tag on the 3D model"
                        onClick={() => beginPlacementForSensor(sensor)}
                      >
                        <Icon name="add_location_alt" />
                        <span>Place</span>
                      </button>
                    )}
                    {canEdit && (
                      <button
                        type="button"
                        className="sf-row-delete"
                        title="Delete sensor"
                        aria-label={`Delete ${sensor.name}`}
                        onClick={() => deleteSensor(sensor)}
                      >
                        <Icon name="delete" />
                      </button>
                    )}
                  </div>
                );
              })}

              {!visibleSensors.length && modelSensors.length > 0 && (
                <div className="sf-list-empty">
                  <strong>No matching sensors</strong>
                  <span>Try a different name, tag or notes.</span>
                  <button type="button" className="sf-btn sf-btn--small" onClick={() => setSearch('')}>Clear search</button>
                </div>
              )}
              {!visibleSensors.length && !modelSensors.length && (
                <div className="sf-list-empty">
                  <strong>No sensors marked yet</strong>
                  <span>
                    {canEdit
                      ? 'Use “Place new sensor” and click the equipment surface to mark the first sensor location.'
                      : 'An administrator has not marked any sensor locations on this equipment yet.'}
                  </span>
                  {canEdit && (
                    <button type="button" className="sf-btn sf-btn--small sf-btn--primary" onClick={beginPlacement}>
                      <Icon name="add_location_alt" />
                      Place first sensor
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="sf-library-foot">
              <Icon name={canEdit ? 'edit_location_alt' : 'info'} />
              <span>
                {canEdit
                  ? 'Click an UNPLACED tag to place it on the 3D surface. Admins can also mark new sensors and delete sensors from this list.'
                  : 'Select a sensor to see where it is installed on this equipment.'}
              </span>
            </div>
          </aside>

          <section className="sf-viewer-shell">
            <div className="sf-viewer-head">
              <button
                type="button"
                className="sf-library-toggle"
                onClick={() => setLibraryCollapsed((value) => !value)}
                title={libraryCollapsed ? 'Show sensor list' : 'Hide sensor list'}
                aria-label={libraryCollapsed ? 'Show sensor list' : 'Hide sensor list'}
                aria-expanded={!libraryCollapsed}
                aria-controls="sf-sensor-list"
              >
                <Icon name={libraryCollapsed ? 'chevron_right' : 'chevron_left'} />
                <span>{libraryCollapsed ? 'Show sensors' : 'Hide sensors'}</span>
              </button>
              <div className="sf-viewer-title">
                <h2>{activeModel.name}</h2>
              </div>
              {canEdit && (
                <div className="sf-viewer-actions">
                  <button
                    type="button"
                    className="sf-btn sf-btn--danger"
                    onClick={() => deleteModel(activeModel)}
                    disabled={placing || deletingModelId !== null}
                    title="Delete this equipment model and all of its sensors"
                  >
                    <Icon name="delete" />
                    <span>{deletingModelId === activeModel.id ? 'Deleting…' : 'Delete model'}</span>
                  </button>
                  <button
                    type="button"
                    className={`sf-btn ${placing ? 'sf-btn--active' : ''}`}
                    onClick={placing ? cancelPlacement : beginPlacement}
                    disabled={deletingModelId !== null}
                  >
                    <Icon name={placing ? 'close' : 'add_location_alt'} />
                    <span>{placing ? 'Cancel placement' : 'Place new sensor'}</span>
                  </button>
                </div>
              )}
            </div>
            <div className="sf-viewer">
              <SensorModelViewer
                model={activeModel}
                sensors={placedModelSensors}
                selectedSensorId={selectedSensorId}
                focusNonce={focusNonce}
                placing={placing}
                onSelectSensor={handleSelectSensor}
                onSurfacePick={handleSurfacePick}
              />
            </div>
            <div className="sf-viewer-hint" role="note">
              Right-click + drag to pan · Scroll to zoom · Left-click + drag to rotate
            </div>
          </section>
        </div>
      )}

      {sensorDialog && pendingPoint && (
        <div className="sf-modal-backdrop" role="presentation">
          <form className="sf-modal" onSubmit={saveSensor} role="dialog" aria-modal="true" aria-label="Place sensor marker">
            <div className="sf-modal-head">
              <div>
                <span className="sf-eyebrow">SURFACE POSITION SELECTED</span>
                <h2>Mark a sensor location</h2>
              </div>
              <button type="button" className="sf-icon-btn" onClick={cancelPlacement} aria-label="Close">
                <Icon name="close" />
              </button>
            </div>
            <div className="sf-point-preview">
              <span><Icon name="precision_manufacturing" /> {activeModel?.name}</span>
              <code>X {pendingPoint.x.toFixed(2)} · Y {pendingPoint.y.toFixed(2)} · Z {pendingPoint.z.toFixed(2)}</code>
            </div>
            {sensorDialog.error && <div className="sf-form-error" role="alert">{sensorDialog.error}</div>}
            <label className="sf-field">
              <span>SENSOR NAME</span>
              <input
                value={sensorDialog.name}
                onChange={(event) => setSensorDialog((current) => ({ ...current, name: event.target.value }))}
                placeholder="e.g. Discharge Pressure Transmitter"
                autoFocus
                disabled={sensorDialog.saving}
              />
            </label>
            <label className="sf-field">
              <span>SENSOR TAG / ID</span>
              <input
                value={sensorDialog.tag}
                onChange={(event) => setSensorDialog((current) => ({ ...current, tag: event.target.value }))}
                placeholder="e.g. PT-101"
                disabled={sensorDialog.saving}
              />
              <small>The tag / identifier users will search for. It must be unique on this equipment.</small>
            </label>
            <label className="sf-field">
              <span>LOCATION NOTES <em>optional</em></span>
              <textarea
                rows={3}
                value={sensorDialog.notes}
                onChange={(event) => setSensorDialog((current) => ({ ...current, notes: event.target.value }))}
                placeholder="Describe how to reach this sensor on the equipment."
                disabled={sensorDialog.saving}
              />
            </label>
            <div className="sf-modal-actions">
              <button type="button" className="sf-btn" onClick={cancelPlacement} disabled={sensorDialog.saving}>Cancel</button>
              <button type="submit" className="sf-btn sf-btn--primary" disabled={sensorDialog.saving}>
                {sensorDialog.saving ? 'Saving…' : 'Save sensor location'}
              </button>
            </div>
          </form>
        </div>
      )}

      {uploadOpen && (
        <div className="sf-modal-backdrop" role="presentation">
          <form className="sf-modal" onSubmit={submitUpload} role="dialog" aria-modal="true" aria-label="Add equipment model">
            <div className="sf-modal-head">
              <div>
                <span className="sf-eyebrow">3D EQUIPMENT</span>
                <h2>Add equipment model</h2>
              </div>
              <button
                type="button"
                className="sf-icon-btn"
                onClick={() => { if (!upload.saving) { setUploadOpen(false); setUpload({ name: '', description: '', file: null, error: '', saving: false }); } }}
                aria-label="Close"
              ><Icon name="close" /></button>
            </div>
            {upload.error && <div className="sf-form-error" role="alert">{upload.error}</div>}
            <label className="sf-field">
              <span>GLB FILE <em>required</em></span>
              <input
                type="file"
                accept=".glb,model/gltf-binary"
                onChange={(event) => setUpload((current) => ({ ...current, file: event.target.files?.[0] || null, error: '' }))}
                disabled={upload.saving}
              />
              <small>Self-contained binary glTF (.glb), up to 160 MB. The upload is optimised for web viewing.</small>
            </label>
            <label className="sf-field">
              <span>EQUIPMENT NAME</span>
              <input
                value={upload.name}
                onChange={(event) => setUpload((current) => ({ ...current, name: event.target.value }))}
                placeholder="e.g. Mud Pump 14T2200"
                disabled={upload.saving}
              />
            </label>
            <label className="sf-field">
              <span>DESCRIPTION <em>optional</em></span>
              <textarea
                rows={3}
                value={upload.description}
                onChange={(event) => setUpload((current) => ({ ...current, description: event.target.value }))}
                placeholder="Asset number or location of this equipment."
                disabled={upload.saving}
              />
            </label>
            {upload.saving && <div className="sf-form-note">Uploading and optimising the 3D model… this can take a moment for large files.</div>}
            <div className="sf-modal-actions">
              <button
                type="button"
                className="sf-btn"
                onClick={() => { setUploadOpen(false); setUpload({ name: '', description: '', file: null, error: '', saving: false }); }}
                disabled={upload.saving}
              >Cancel</button>
              <button type="submit" className="sf-btn sf-btn--primary" disabled={upload.saving}>
                {upload.saving ? 'Uploading…' : 'Add equipment model'}
              </button>
            </div>
          </form>
        </div>
      )}

      {toast && (
        <div className={`sf-toast ${toast.kind === 'error' ? 'is-error' : ''}`} role="status">
          <Icon name={toast.kind === 'error' ? 'error' : 'check_circle'} />
          <span>{toast.message}</span>
        </div>
      )}
    </div>
  );
}
