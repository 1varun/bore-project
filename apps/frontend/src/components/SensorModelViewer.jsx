import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { apiArrayBuffer } from '../api';

const VIEW_DIRECTION = new THREE.Vector3(0.6, 0.45, 1).normalize();
const UP = new THREE.Vector3(0, 1, 0);
const PIN_BALL_Y = 1.0;
const MODEL_BUFFER_CACHE = new Map();
const MODEL_BUFFER_LIMIT = 2;

const NORMAL_DIRECTIONS = [];
for (let x = -1; x <= 1; x += 1) {
  for (let y = -1; y <= 1; y += 1) {
    for (let z = -1; z <= 1; z += 1) {
      if (x || y || z) NORMAL_DIRECTIONS.push(new THREE.Vector3(x, y, z).normalize());
    }
  }
}

function disposeMaterial(material) {
  if (!material) return;
  Object.values(material).forEach((value) => {
    if (value && value.isTexture) value.dispose();
  });
  material.dispose?.();
}

function disposeObject(root) {
  if (!root) return;
  root.traverse((object) => {
    object.geometry?.dispose?.();
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    materials.forEach(disposeMaterial);
  });
}

export default function SensorModelViewer({
  model,
  sensors,
  selectedSensorId,
  focusNonce,
  placing = false,
  onSelectSensor,
  onSurfacePick,
}) {
  const hostRef = useRef(null);
  const viewerApi = useRef(null);
  const pinLabelRef = useRef(null);
  const sensorsRef = useRef(sensors);
  const selectedRef = useRef(selectedSensorId);
  const placingRef = useRef(Boolean(placing));
  const onSelectRef = useRef(onSelectSensor);
  const onPickRef = useRef(onSurfacePick);
  const [status, setStatus] = useState({ phase: 'idle', message: '' });
  const [retry, setRetry] = useState(0);
  const [readyTick, setReadyTick] = useState(0);
  const [loadProgress, setLoadProgress] = useState(0);
  const [seeThrough, setSeeThrough] = useState(false);
  const [ghostOpacity, setGhostOpacity] = useState(14);
  const [showAllPins, setShowAllPins] = useState(true);
  const [showPesos, setShowPesos] = useState(true);
  const seeThroughRef = useRef(false);
  const ghostOpacityRef = useRef(14);
  const showAllPinsRef = useRef(true);
  const showPesosRef = useRef(true);

  sensorsRef.current = sensors;
  selectedRef.current = selectedSensorId;
  placingRef.current = Boolean(placing);
  onSelectRef.current = onSelectSensor;
  onPickRef.current = onSurfacePick;
  seeThroughRef.current = seeThrough;
  ghostOpacityRef.current = ghostOpacity;
  showAllPinsRef.current = showAllPins;
  showPesosRef.current = showPesos;

  useEffect(() => {
    const host = hostRef.current;
    if (!model || !host) {
      viewerApi.current = null;
      setStatus({ phase: 'idle', message: '' });
      return undefined;
    }

    let cancelled = false;
    const abortController = new AbortController();
    let renderer = null;
    let scene = null;
    let camera = null;
    let controls = null;
    let modelRoot = null;
    let surfaceGrid = null;
    let environmentSource = null;
    let environmentTarget = null;
    let animationFrame = 0;
    let resizeObserver = null;
    let tween = null;
    let pointerDown = null;

    let modelCenter = new THREE.Vector3();
    let modelRadius = 1;
    let meshList = [];
    let pesoMeshes = [];
    let materialInfo = null;
    const normalCache = new Map();
    const pinCache = new Map();
    let labelOccluded = false;
    let labelOcclusionAt = 0;
    let labelLastSensor = null;

    let stemGeometry = null;
    let ballGeometry = null;
    let stemMaterial = null;
    let normalMaterial = null;
    let selectedMaterial = null;

    setStatus({ phase: 'loading', message: 'Loading equipment model…' });
    setLoadProgress(0);
    setReadyTick(0);

    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setClearColor(0x000000, 0);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.0;
      renderer.domElement.className = 'sf-canvas';
      renderer.domElement.setAttribute('aria-label', `Interactive 3D model of ${model.name}`);
      renderer.domElement.setAttribute('role', 'img');
      host.replaceChildren(renderer.domElement);
    } catch (error) {
      console.error('Unable to start the 3D viewer', error);
      setStatus({ phase: 'error', message: 'The 3D viewer could not start. Check that WebGL is enabled in this browser.' });
      return () => { cancelled = true; abortController.abort(); };
    }

    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(45, 16 / 10, 0.01, 1000);
    camera.position.set(3, 2, 4);
    try {
      const pmrem = new THREE.PMREMGenerator(renderer);
      environmentSource = new RoomEnvironment();
      environmentTarget = pmrem.fromScene(environmentSource, 0.04);
      scene.environment = environmentTarget.texture;
      scene.environmentIntensity = 0.9;
      environmentSource.dispose?.();
      environmentSource = null;
      pmrem.dispose();
    } catch (error) {
      console.warn('Room lighting environment was unavailable; using direct lights only.', error);
    }
    // Match the reference viewer's restrained studio lighting so CAD colours and
    // dark edge lines keep their contrast instead of washing out.
    const sunLight = new THREE.DirectionalLight(0xffffff, 1.2);
    sunLight.position.set(3, 8, 5);
    scene.add(sunLight);

    controls = new OrbitControls(camera, renderer.domElement);
    controls.cursorStyle = 'grab';
    controls.enableDamping = true;
    controls.dampingFactor = 0.085;
    controls.rotateSpeed = 0.72;
    controls.zoomSpeed = 0.88;
    controls.panSpeed = 0.7;
    controls.screenSpacePanning = true;

    const resize = () => {
      const width = host.clientWidth;
      const height = host.clientHeight;
      if (width < 1 || height < 1 || !renderer || !camera) return;
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    };
    resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(host);
    resize();

    const animateCamera = (destination, target, duration = 700) => {
      if (!camera || !controls) return;
      if (controls.enableDamping) {
        // Clear leftover orbit inertia so a selected-sensor view lands on the clear angle.
        controls.enableDamping = false;
        controls.update();
        controls.enableDamping = true;
      }
      tween = {
        startedAt: performance.now(),
        duration,
        fromPosition: camera.position.clone(),
        toPosition: destination.clone(),
        fromTarget: controls.target.clone(),
        toTarget: target.clone(),
      };
    };

    const fitCamera = () => {
      if (!camera || !controls) return;
      const distance = Math.max(modelRadius * 1.95, controls.minDistance * 1.3);
      camera.position.copy(modelCenter).addScaledVector(VIEW_DIRECTION, distance);
      camera.near = Math.max(modelRadius / 800, 0.0001);
      camera.far = Math.max(modelRadius * 80, 100);
      camera.updateProjectionMatrix();
      controls.target.copy(modelCenter);
      controls.minDistance = Math.max(modelRadius * 0.04, 0.0001);
      controls.maxDistance = Math.max(modelRadius * 24, 10);
      controls.update();
      tween = null;
    };

    const frameAll = () => {
      if (!camera || !controls) return;
      const distance = Math.max(modelRadius * 1.95, controls.minDistance * 1.3);
      animateCamera(modelCenter.clone().addScaledVector(VIEW_DIRECTION, distance), modelCenter.clone(), 620);
    };

    const ensurePinAssets = () => {
      if (stemGeometry) return;
      stemGeometry = new THREE.CylinderGeometry(0.04, 0.07, 0.8, 8);
      stemGeometry.translate(0, 0.4, 0);
      ballGeometry = new THREE.SphereGeometry(0.21, 16, 12);
      stemMaterial = new THREE.MeshStandardMaterial({ color: 0xd8dde3, roughness: 0.5, metalness: 0.2 });
      normalMaterial = new THREE.MeshStandardMaterial({
        color: 0x45c7da, emissive: 0x0a5362, emissiveIntensity: 0.6, metalness: 0.2, roughness: 0.34,
      });
      selectedMaterial = new THREE.MeshStandardMaterial({
        color: 0x00e5ff, emissive: 0x00b8d4, emissiveIntensity: 1.0, metalness: 0.2, roughness: 0.28,
      });
    };

    const normalFor = (sensor) => {
      const key = `${sensor.x}|${sensor.y}|${sensor.z}`;
      if (normalCache.has(key)) return normalCache.get(key);
      const localPoint = new THREE.Vector3(sensor.x, sensor.y, sensor.z);
      const worldPoint = modelRoot.localToWorld(localPoint.clone());
      const probeDistance = Math.max(modelRadius * 2.4, 0.01);
      let bestHit = null;
      let bestGap = Infinity;
      let bestDirection = null;
      for (const direction of NORMAL_DIRECTIONS) {
        const origin = worldPoint.clone().addScaledVector(direction, probeDistance);
        const raycaster = new THREE.Raycaster(origin, direction.clone().negate(), 0, probeDistance);
        const hits = raycaster.intersectObjects(meshList, false);
        if (!hits.length) continue;
        const gap = hits[0].point.distanceToSquared(worldPoint);
        if (gap < bestGap) {
          bestGap = gap;
          bestHit = hits[0];
          bestDirection = direction;
        }
      }
      let normal;
      if (bestHit?.face) {
        normal = bestHit.face.normal.clone().transformDirection(bestHit.object.matrixWorld).normalize();
        if (bestDirection && normal.dot(bestDirection) < 0) normal.negate();
        normal.applyQuaternion(modelRoot.quaternion.clone().invert()).normalize();
      } else {
        normal = localPoint.clone().sub(modelCenter);
      }
      if (normal.lengthSq() < 1e-10) normal.set(0, 1, 0);
      normal.normalize();
      normalCache.set(key, normal);
      return normal;
    };

    const syncPins = () => {
      if (!modelRoot || !camera) return;
      ensurePinAssets();
      const cameraLocal = modelRoot.worldToLocal(camera.position.clone());
      const seen = new Set();
      for (const sensor of sensorsRef.current) {
        const key = `${sensor.x}|${sensor.y}|${sensor.z}`;
        let entry = pinCache.get(sensor.id);
        if (entry && entry.key !== key) {
          modelRoot.remove(entry.group);
          pinCache.delete(sensor.id);
          entry = null;
        }
        if (!entry) {
          const normal = normalFor(sensor);
          const group = new THREE.Group();
          const stem = new THREE.Mesh(stemGeometry, stemMaterial);
          const ball = new THREE.Mesh(ballGeometry, normalMaterial);
          ball.position.y = PIN_BALL_Y;
          group.add(stem, ball);
          group.userData.sensorId = sensor.id;
          group.position.set(sensor.x, sensor.y, sensor.z).addScaledVector(normal, Math.max(modelRadius * 0.0003, 0.0001));
          group.quaternion.setFromUnitVectors(UP, normal);
          group.renderOrder = 2;
          modelRoot.add(group);
          entry = { group, ball, normal, key };
          pinCache.set(sensor.id, entry);
        }
        const isSelected = sensor.id === selectedRef.current;
        entry.ball.material = isSelected ? selectedMaterial : normalMaterial;
        const distance = Math.max(0.001, cameraLocal.distanceTo(entry.group.position));
        const scale = Math.max(modelRadius * 0.03, distance * 0.022) * (isSelected ? 1.7 : 1);
        entry.group.scale.setScalar(scale);
        entry.group.visible = showAllPinsRef.current || isSelected;
        seen.add(sensor.id);
      }
      for (const [id, entry] of pinCache) {
        if (!seen.has(id)) {
          modelRoot.remove(entry.group);
          pinCache.delete(id);
        }
      }
    };

    const focusSensor = (sensorId) => {
      const sensor = sensorsRef.current.find((item) => item.id === sensorId);
      if (!sensor || !modelRoot || !camera || !controls) return;
      const localPoint = new THREE.Vector3(sensor.x, sensor.y, sensor.z);
      const worldPoint = modelRoot.localToWorld(localPoint.clone()).clone();
      const localNormal = normalFor(sensor);
      const worldNormal = localNormal.clone().applyQuaternion(modelRoot.quaternion).normalize();
      const baseDistance = Math.max(modelRadius * 1.3, controls.minDistance * 1.3);
      const currentDirection = camera.position.clone().sub(worldPoint);
      if (currentDirection.lengthSq() < 1e-10) currentDirection.copy(VIEW_DIRECTION);
      currentDirection.normalize();
      const directions = [];
      const directionCount = 96;
      for (let index = 0; index < directionCount; index += 1) {
        const y = 1 - (2 * (index + 0.5)) / directionCount;
        const ring = Math.sqrt(Math.max(0, 1 - y * y));
        const azimuth = index * Math.PI * (3 - Math.sqrt(5));
        const direction = new THREE.Vector3(Math.cos(azimuth) * ring, y, Math.sin(azimuth) * ring).normalize();
        if (direction.dot(worldNormal) < -0.12) continue;
        directions.push({
          direction,
          score: direction.dot(worldNormal) + direction.y * 0.2 + direction.dot(currentDirection) * 0.16,
        });
      }
      directions.sort((left, right) => right.score - left.score);
      const margin = Math.max(modelRadius * 0.007, 0.002);
      let found = false;
      for (const scale of [1, 0.7, 1.4]) {
        const distance = baseDistance * scale;
        for (const { direction } of directions) {
          const candidate = worldPoint.clone().addScaledVector(direction, distance);
          const rayDirection = worldPoint.clone().sub(candidate);
          const rayLength = rayDirection.length();
          rayDirection.normalize();
          const raycaster = new THREE.Raycaster(candidate, rayDirection, 0, rayLength);
          const hits = raycaster.intersectObjects(meshList, false);
          if (hits.some((hit) => hit.distance < rayLength - margin)) continue;
          animateCamera(candidate, worldPoint, 720);
          found = true;
          break;
        }
        if (found) break;
      }
      if (!found) {
        animateCamera(worldPoint.clone().addScaledVector(worldNormal, baseDistance), worldPoint, 720);
      }
    };

    const applyViewOptions = () => {
      if (materialInfo) {
        const on = seeThroughRef.current;
        const opacity = Math.max(0.03, Math.min(0.6, ghostOpacityRef.current / 100));
        materialInfo.forEach((original, material) => {
          if (on) {
            material.transparent = true;
            material.opacity = Math.min(original.opacity, opacity);
            material.depthWrite = false;
          } else {
            material.transparent = original.transparent;
            material.opacity = original.opacity;
            material.depthWrite = original.depthWrite;
          }
          material.needsUpdate = true;
        });
      }
      pesoMeshes.forEach((mesh) => { mesh.visible = showPesosRef.current; });
    };
    viewerApi.current = { focusSensor, frameAll, applyViewOptions };

    const updatePinLabel = (now = performance.now()) => {
      const label = pinLabelRef.current;
      if (!label || !camera || !modelRoot) return;
      const selectedId = selectedRef.current;
      const entry = selectedId === null || selectedId === undefined ? null : pinCache.get(selectedId);
      const sensor = selectedId === null || selectedId === undefined
        ? null
        : sensorsRef.current.find((item) => item.id === selectedId);
      if (!entry || !sensor || !entry.group.visible) {
        label.style.display = 'none';
        return;
      }
      if (labelLastSensor !== selectedId) {
        labelLastSensor = selectedId;
        labelOccluded = false;
        labelOcclusionAt = 0;
      }
      const width = host.clientWidth;
      const height = host.clientHeight;
      const labelPoint = entry.group.localToWorld(new THREE.Vector3(0, PIN_BALL_Y + 0.45, 0)).clone();
      const screenPoint = labelPoint.clone().project(camera);
      // Hide the label when the pin's anchor is outside the visible viewport.
      if (screenPoint.z < -1 || screenPoint.z > 1
        || screenPoint.x < -1 || screenPoint.x > 1
        || screenPoint.y < -1 || screenPoint.y > 1) {
        label.style.display = 'none';
        return;
      }
      // Also hide it when the pin is behind equipment. Throttle this raycast
      // check; it only runs for the single selected pin.
      if (now - labelOcclusionAt > 150) {
        labelOcclusionAt = now;
        const ballWorld = entry.group.localToWorld(new THREE.Vector3(0, PIN_BALL_Y, 0)).clone();
        const rayDirection = ballWorld.clone().sub(camera.position);
        const rayDistance = rayDirection.length();
        labelOccluded = false;
        if (rayDistance > 1e-5) {
          rayDirection.normalize();
          const visiblePesos = pesoMeshes.filter((mesh) => mesh.isMesh && mesh.visible);
          const blockers = visiblePesos.length ? meshList.concat(visiblePesos) : meshList;
          const occlusionRay = new THREE.Raycaster(
            camera.position.clone(), rayDirection, 0,
            Math.max(0, rayDistance - Math.max(entry.group.scale.x * 1.5, 0.002)),
          );
          labelOccluded = occlusionRay.intersectObjects(blockers, false).length > 0;
        }
      }
      if (labelOccluded) {
        label.style.display = 'none';
        return;
      }
      label.textContent = sensor.sensor_tag ? `${sensor.sensor_tag} · ${sensor.name}` : sensor.name;
      label.style.display = 'block';
      label.style.transform = `translate3d(${((screenPoint.x * 0.5 + 0.5) * width).toFixed(1)}px, ${((-screenPoint.y * 0.5 + 0.5) * height).toFixed(1)}px, 0) translate(-50%, -100%)`;
    };

    const tick = (now) => {
      animationFrame = requestAnimationFrame(tick);
      if (!renderer || !scene || !camera || !controls) return;
      if (tween) {
        const progress = Math.min(1, Math.max(0, (now - tween.startedAt) / tween.duration));
        const eased = 1 - (1 - progress) ** 3;
        camera.position.lerpVectors(tween.fromPosition, tween.toPosition, eased);
        controls.target.lerpVectors(tween.fromTarget, tween.toTarget, eased);
        if (progress >= 1) tween = null;
      }
      controls.update();
      if (modelRoot) syncPins();
      renderer.render(scene, camera);
      updatePinLabel(now);
    };
    animationFrame = requestAnimationFrame(tick);

    const onPointerDown = (event) => {
      if (event.button !== 0) return;
      pointerDown = { x: event.clientX, y: event.clientY, button: event.button };
    };

    const onPointerUp = (event) => {
      const start = pointerDown;
      pointerDown = null;
      if (!start || event.button !== 0 || !camera || !modelRoot) return;
      if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 6) return;
      const rect = renderer.domElement.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const pointer = new THREE.Vector2(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        -((event.clientY - rect.top) / rect.height) * 2 + 1,
      );
      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(pointer, camera);

      if (placingRef.current) {
        const hits = raycaster.intersectObjects(meshList, false);
        if (!hits.length) return;
        const localPoint = modelRoot.worldToLocal(hits[0].point.clone());
        onPickRef.current?.({
          x: Math.round(localPoint.x * 1e5) / 1e5,
          y: Math.round(localPoint.y * 1e5) / 1e5,
          z: Math.round(localPoint.z * 1e5) / 1e5,
        });
        return;
      }

      const pinGroups = [...pinCache.values()].filter((entry) => entry.group.visible).map((entry) => entry.group);
      if (!pinGroups.length) return;
      const hits = raycaster.intersectObjects(pinGroups, true);
      if (!hits.length) return;
      const hit = hits[0];
      const blockerDirection = hit.point.clone().sub(camera.position);
      const blockerDistance = blockerDirection.length();
      if (blockerDistance > 1e-5) {
        blockerDirection.normalize();
        const blocker = new THREE.Raycaster(
          camera.position.clone(), blockerDirection, 0, Math.max(0, blockerDistance - modelRadius * 0.0015),
        );
        if (blocker.intersectObjects(meshList, false).length) return;
      }
      let node = hit.object;
      while (node && node.userData.sensorId === undefined) node = node.parent;
      if (node?.userData.sensorId !== undefined) onSelectRef.current?.(node.userData.sensorId);
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    const cacheKey = `${model.id}:${model.sha256 || model.updated_at || model.file_size || ''}`;
    let bufferPromise;
    const cachedBuffer = MODEL_BUFFER_CACHE.get(cacheKey);
    if (cachedBuffer) {
      MODEL_BUFFER_CACHE.delete(cacheKey);
      MODEL_BUFFER_CACHE.set(cacheKey, cachedBuffer);
      bufferPromise = Promise.resolve(cachedBuffer);
    } else {
      const fileVersion = encodeURIComponent(model.sha256 || model.updated_at || model.file_size || '');
      bufferPromise = apiArrayBuffer(`/api/sensor-locator/models/${model.id}/file?v=${fileVersion}`, {
        signal: abortController.signal,
        onProgress: (ratio) => {
          if (!cancelled && ratio !== null) {
            setLoadProgress(Math.max(0, Math.min(99, Math.round(ratio * 100))));
          }
        },
      })
        .then((buffer) => {
          if (!cancelled) {
            MODEL_BUFFER_CACHE.set(cacheKey, buffer);
            while (MODEL_BUFFER_CACHE.size > MODEL_BUFFER_LIMIT) {
              MODEL_BUFFER_CACHE.delete(MODEL_BUFFER_CACHE.keys().next().value);
            }
          }
          return buffer;
        });
    }

    bufferPromise
      .then((buffer) => {
        if (cancelled) return;
        setLoadProgress(100);
        setStatus({ phase: 'loading', message: 'Preparing the 3D equipment…' });
        const loader = new GLTFLoader();
        loader.parse(
          buffer,
          '',
          (gltf) => {
            if (cancelled) {
              disposeObject(gltf.scene);
              return;
            }
            modelRoot = gltf.scene;
            modelRoot.updateMatrixWorld(true);
            meshList = [];
            pesoMeshes = [];
            materialInfo = new Map();
            modelRoot.traverse((object) => {
              if (!object.isMesh && !object.isLine) return;
              // GLTFLoader sanitizes object names (dots/spaces are changed); the
              // original glTF name is kept in userData.name. Check both so the
              // CAD `_PESO.PRT` envelope hierarchy is detected reliably.
              const originalName = (node) => (node?.userData && node.userData.name) || node?.name || '';
              let node = object;
              let isPeso = false;
              while (node && !isPeso) {
                if (/PESO/i.test(originalName(node))) isPeso = true;
                node = node.parent;
              }
              object.userData.sfPeso = isPeso;
              if (isPeso) {
                object.visible = false;
                pesoMeshes.push(object);
              }
              if (!object.isMesh) return;
              if (!isPeso) meshList.push(object);
              if (!object.material) object.material = new THREE.MeshStandardMaterial({ color: 0x95a6b9, metalness: 0.45, roughness: 0.48 });
              const materials = Array.isArray(object.material) ? object.material : [object.material];
              materials.forEach((material) => {
                if ('envMapIntensity' in material) material.envMapIntensity = 0.9;
                if (material && !materialInfo.has(material)) {
                  materialInfo.set(material, {
                    transparent: material.transparent,
                    opacity: material.opacity,
                    depthWrite: material.depthWrite,
                  });
                }
              });
            });

            const bounds = new THREE.Box3().setFromObject(modelRoot);
            if (bounds.isEmpty()) {
              setStatus({ phase: 'error', message: 'This model does not contain any visible geometry.' });
              return;
            }
            const sphere = bounds.getBoundingSphere(new THREE.Sphere());
            modelCenter = sphere.center.clone();
            modelRadius = Math.max(sphere.radius, 0.001);
            // Subtle horizontal criss-cross grid at the equipment base, so the
            // ground plane and viewing orientation are easy to read.
            const footprint = Math.max(bounds.max.x - bounds.min.x, bounds.max.z - bounds.min.z);
            surfaceGrid = new THREE.GridHelper(
              Math.max(footprint * 1.16, modelRadius * 0.6),
              12,
              0x5e819b,
              0x304a5e,
            );
            surfaceGrid.position.set(modelCenter.x, bounds.min.y - modelRadius * 0.012, modelCenter.z);
            const gridMaterials = Array.isArray(surfaceGrid.material) ? surfaceGrid.material : [surfaceGrid.material];
            gridMaterials.forEach((material) => {
              material.transparent = true;
              material.opacity = 0.5;
              material.depthWrite = false;
            });
            surfaceGrid.renderOrder = -2;
            scene.add(surfaceGrid);
            scene.add(modelRoot);
            applyViewOptions();
            fitCamera();
            setStatus({ phase: 'ready', message: '' });
            setReadyTick((value) => value + 1);
          },
          (error) => {
            console.error('Unable to parse the sensor locator GLB', error);
            if (!cancelled) setStatus({ phase: 'error', message: 'The uploaded GLB could not be read. Re-upload the equipment model or try again.' });
          },
        );
      })
      .catch((error) => {
        if (cancelled || error?.name === 'AbortError') return;
        console.error('Unable to load the sensor locator GLB', error);
        setStatus({ phase: 'error', message: error?.message || 'The equipment model could not be loaded. Try again.' });
      });

    return () => {
      cancelled = true;
      abortController.abort();
      cancelAnimationFrame(animationFrame);
      resizeObserver?.disconnect();
      if (renderer) {
        renderer.domElement.removeEventListener('pointerdown', onPointerDown);
        renderer.domElement.removeEventListener('pointerup', onPointerUp);
      }
      controls?.dispose();
      pinCache.forEach((entry) => {
        entry.group.parent?.remove(entry.group);
      });
      pinCache.clear();
      stemGeometry?.dispose();
      ballGeometry?.dispose();
      stemMaterial?.dispose();
      normalMaterial?.dispose();
      selectedMaterial?.dispose();
      if (modelRoot) disposeObject(modelRoot);
      if (surfaceGrid) {
        scene?.remove?.(surfaceGrid);
        surfaceGrid.geometry?.dispose?.();
        const gridMaterials = Array.isArray(surfaceGrid.material) ? surfaceGrid.material : [surfaceGrid.material];
        gridMaterials.forEach((material) => material?.dispose?.());
        surfaceGrid = null;
      }
      environmentSource?.dispose?.();
      environmentTarget?.dispose?.();
      scene?.clear?.();
      renderer?.dispose?.();
      if (renderer?.domElement?.parentNode === host) host.removeChild(renderer.domElement);
      viewerApi.current = null;
      if (pinLabelRef.current) pinLabelRef.current.style.display = 'none';
    };
  }, [model?.id, retry]);

  useEffect(() => {
    if (selectedSensorId !== null && selectedSensorId !== undefined) {
      viewerApi.current?.focusSensor(selectedSensorId);
    }
  }, [selectedSensorId, focusNonce, readyTick]);

  useEffect(() => {
    const canvas = hostRef.current?.querySelector('canvas');
    if (canvas) canvas.style.cursor = placing ? 'crosshair' : '';
  }, [placing, status.phase]);

  useEffect(() => {
    viewerApi.current?.applyViewOptions();
  }, [seeThrough, ghostOpacity, showAllPins, showPesos]);

  return (
    <div className="sf-viewer-wrap">
      <div ref={hostRef} className="sf-canvas-host" />
      <div ref={pinLabelRef} className="sf-pin-label" aria-hidden="true" />
      <div className="sf-view-options" aria-label="3D viewer options">
        <label className="sf-option" title="Fades the equipment body so you can see sensors through it">
          <input type="checkbox" checked={seeThrough} onChange={(event) => setSeeThrough(event.target.checked)} />
          <span>See-through mode (ghost body)</span>
        </label>
        <label className="sf-opacity">
          <span>Opacity</span>
          <input type="range" min="3" max="60" value={ghostOpacity} onChange={(event) => setGhostOpacity(Number(event.target.value))} />
          <span>{ghostOpacity}%</span>
        </label>
        <label className="sf-option">
          <input type="checkbox" checked={showAllPins} onChange={(event) => setShowAllPins(event.target.checked)} />
          <span>Show all sensor pins</span>
        </label>
        <label className="sf-option" title="Weight/mass-property envelope bodies exported with the CAD model">
          <input type="checkbox" checked={showPesos} onChange={(event) => setShowPesos(event.target.checked)} />
          <span>Show Body Envelope</span>
        </label>
      </div>
      {placing && status.phase === 'ready' && (
        <div className="sf-placement-banner" role="status">
          Click the equipment surface to place the sensor.
        </div>
      )}
      {status.phase === 'loading' && (
        <div className="sf-viewer-message" role="status">
          <strong>Loading 3D model…</strong>
          <div className="sf-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow={loadProgress}>
            <span style={{ width: `${loadProgress}%` }} />
          </div>
          <span className="sf-progress-pct">{loadProgress}%</span>
          <span>{status.message}</span>
        </div>
      )}
      {status.phase === 'error' && (
        <div className="sf-viewer-message sf-viewer-message--error" role="alert">
          <strong>Could not display this model</strong>
          <span>{status.message}</span>
          <button type="button" className="sf-btn" onClick={() => setRetry((value) => value + 1)}>Try again</button>
        </div>
      )}
      <div className="sf-view-actions">
        <button
          type="button"
          className="sf-best-view"
          onClick={() => { if (selectedSensorId !== null && selectedSensorId !== undefined) viewerApi.current?.focusSensor(selectedSensorId); }}
          disabled={status.phase !== 'ready' || selectedSensorId === null || selectedSensorId === undefined}
          title="Best fit: move the camera to a clear view of the selected sensor"
        >
          Best view
        </button>
        <button type="button" className="sf-reset-view" onClick={() => viewerApi.current?.frameAll()} disabled={status.phase !== 'ready'}>
          Reset view
        </button>
      </div>
    </div>
  );
}
