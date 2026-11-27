/**
 * Third-Person Orbit Camera Controller
 * Follows player directly with pitch, yaw, zoom, obstacle collision, and mobile touch support.
 */
import * as THREE from "https://esm.sh/three@0.160.0";

export class CameraController {
  constructor(camera, domElement, world = null) {
    this.camera = camera;
    this.domElement = domElement;
    this.world = world;

    // Orbit Parameters
    this.yaw = 0; // Horizontal angle in radians
    this.pitch = 0.35; // Vertical angle in radians
    this.distance = 16.0;
    this.targetDistance = 16.0;
    this.minDistance = 2.0;
    this.maxDistance = 35.0;

    // Sensitivity
    this.sensitivity = 0.003;
    this.zoomSpeed = 0.002;

    // Target tracking (Raised Y axis)
    this.currentTarget = new THREE.Vector3(0, 4.0, 0);
    this.targetOffset = new THREE.Vector3(0, 4.0, 0);

    // Shift Lock Parameters
    this.isShiftLock = false;
    this.shiftOffset = 0;
    this.targetShiftOffset = 0;
    this.shiftLockDistance = 2.5;

    // State
    this.isRightMouseDown = false;
    this.isPointerLocked = false;
    this.lastPointerX = 0;
    this.lastPointerY = 0;
    this.inputEnabled = true;
    this.eventController = new AbortController();

    this.initEvents();
  }

  getYaw() {
    return this.yaw;
  }

  setShiftLock(enabled) {
    this.isShiftLock = enabled;
    this.targetShiftOffset = enabled ? this.shiftLockDistance : 0;
    if (enabled) {
      this.setPointerLock(true);
    } else if (!this.isRightMouseDown) {
      this.setPointerLock(false);
    }
  }

  setPointerLock(enabled) {
    if (enabled) {
      this.domElement.requestPointerLock?.();
    } else if (document.pointerLockElement === this.domElement) {
      document.exitPointerLock?.();
    }
  }

  isInputAllowed() {
    if (!this.inputEnabled) return false;
    if (window.__studioPlaytestActive && window.__studioViewMode === "server") return false;
    return true;
  }

  setInputEnabled(enabled) {
    this.inputEnabled = Boolean(enabled);
    if (this.inputEnabled && this.isInputAllowed()) {
      if (this.isShiftLock) this.setPointerLock(true);
      return;
    }

    this.isRightMouseDown = false;
    this.setPointerLock(false);
  }

  initEvents() {
    // 1. Mouse Dragging & Right-Click Free Camera Rotation
    const signal = this.eventController.signal;

    this.domElement.addEventListener("mousedown", (e) => {
      if (!this.isInputAllowed()) return;

      if (this.isShiftLock) {
        if (document.pointerLockElement !== this.domElement) {
          this.setPointerLock(true);
        }
        return;
      }

      // When out of shift lock, only right click (e.button === 2) locks mouse and rotates camera
      if (e.button === 2) {
        this.isRightMouseDown = true;
        this.lastPointerX = e.clientX;
        this.lastPointerY = e.clientY;
        this.setPointerLock(true);
      }
    }, { signal });

    window.addEventListener("mouseup", (e) => {
      if (!this.isInputAllowed()) return;

      if (e.button === 2) {
        this.isRightMouseDown = false;
        if (!this.isShiftLock && document.pointerLockElement === this.domElement) {
          this.setPointerLock(false);
        }
      }
    }, { signal });

    window.addEventListener("mousemove", (e) => {
      if (!this.isInputAllowed()) return;

      if (this.isShiftLock) {
        if (document.pointerLockElement === this.domElement) {
          this.rotate(e.movementX * this.sensitivity, e.movementY * this.sensitivity);
        }
      } else if (this.isRightMouseDown) {
        if (document.pointerLockElement === this.domElement) {
          this.rotate(e.movementX * this.sensitivity, e.movementY * this.sensitivity);
        } else {
          const dx = e.movementX || (e.clientX - this.lastPointerX);
          const dy = e.movementY || (e.clientY - this.lastPointerY);
          this.lastPointerX = e.clientX;
          this.lastPointerY = e.clientY;
          this.rotate(dx * this.sensitivity, dy * this.sensitivity);
        }
      }
    }, { signal });

    // 2. Mouse Wheel Zoom
    window.addEventListener(
      "wheel",
      (e) => {
        // Prevent scrolling page
        e.preventDefault();
        if (!this.isInputAllowed()) return;

        this.targetDistance = THREE.MathUtils.clamp(
          this.targetDistance + e.deltaY * 0.012,
          this.minDistance,
          this.maxDistance
        );
      },
      { passive: false, signal }
    );

    // 3. Pointer Lock change listener
    document.addEventListener("pointerlockchange", () => {
      this.isPointerLocked = document.pointerLockElement === this.domElement;
    }, { signal });

    // Context menu disable on canvas for right click dragging
    this.domElement.addEventListener("contextmenu", (e) => {
      e.preventDefault();
    }, { signal });

    // 4. Touch Camera Drag (Right half of screen)
    let touchId = null;
    let touchStartX = 0;
    let touchStartY = 0;

    this.domElement.addEventListener("touchstart", (e) => {
      if (!this.inputEnabled) return;

      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        // Only trigger camera touch on right 60% of screen
        if (t.clientX > window.innerWidth * 0.35 && touchId === null) {
          touchId = t.identifier;
          touchStartX = t.clientX;
          touchStartY = t.clientY;
        }
      }
    }, { signal });

    this.domElement.addEventListener("touchmove", (e) => {
      if (!this.inputEnabled) return;

      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        if (t.identifier === touchId) {
          const dx = t.clientX - touchStartX;
          const dy = t.clientY - touchStartY;
          touchStartX = t.clientX;
          touchStartY = t.clientY;
          this.rotate(dx * this.sensitivity * 1.5, dy * this.sensitivity * 1.5);
        }
      }
    }, { signal });

    const onTouchEnd = (e) => {
      for (let i = 0; i < e.changedTouches.length; i++) {
        if (e.changedTouches[i].identifier === touchId) {
          touchId = null;
        }
      }
    };
    this.domElement.addEventListener("touchend", onTouchEnd, { signal });
    this.domElement.addEventListener("touchcancel", onTouchEnd, { signal });
  }

  dispose() {
    this.inputEnabled = false;
    this.isRightMouseDown = false;
    this.eventController.abort();
    if (document.pointerLockElement === this.domElement) {
      document.exitPointerLock?.();
    }
  }

  rotate(deltaYaw, deltaPitch) {
    this.yaw -= deltaYaw;
    this.pitch = THREE.MathUtils.clamp(this.pitch + deltaPitch, -Math.PI / 3, Math.PI / 2.3);
  }

  update(_delta, playerPos) {
    // Apply camera state directly so movement, shift lock, and zoom have no
    // interpolation lag.
    this.shiftOffset = this.targetShiftOffset;

    // Right vector for camera yaw: (cos(yaw), 0, -sin(yaw))
    const rightX = Math.cos(this.yaw) * this.shiftOffset;
    const rightZ = -Math.sin(this.yaw) * this.shiftOffset;
    const shoulderOffset = new THREE.Vector3(rightX, 0, rightZ);

    const desiredTarget = playerPos.clone().add(this.targetOffset).add(shoulderOffset);
    this.currentTarget.copy(desiredTarget);

    this.distance = this.targetDistance;

    // Spherical coordinates for camera
    const cosPitch = Math.cos(this.pitch);
    const sinPitch = Math.sin(this.pitch);
    const sinYaw = Math.sin(this.yaw);
    const cosYaw = Math.cos(this.yaw);

    const camOffset = new THREE.Vector3(
      this.distance * cosPitch * sinYaw,
      this.distance * sinPitch,
      this.distance * cosPitch * cosYaw
    );

    const desiredCamPos = this.currentTarget.clone().add(camOffset);
    const finalCamPos = this.resolveObstacles(this.currentTarget, desiredCamPos);

    // Prevent camera from clipping below the ground floor (y = 0.45)
    if (finalCamPos.y < 0.45) {
      finalCamPos.y = 0.45;
    }

    this.camera.position.copy(finalCamPos);
    this.camera.lookAt(this.currentTarget);
  }

  resolveObstacles(target, desiredCamPos) {
    if (!this.world?.colliders || this.world.colliders.length === 0) {
      return desiredCamPos;
    }

    const camVector = desiredCamPos.clone().sub(target);
    const fullDist = camVector.length();
    if (fullDist < 0.001) return desiredCamPos;

    const rayDir = camVector.clone().normalize();
    const ray = new THREE.Ray(target, rayDir);
    let closestDistance = fullDist;
    const hitPoint = new THREE.Vector3();
    const cameraRadius = 0.4;
    const nearbyColliders = this.world.getNearbyColliders(
      target,
      fullDist + cameraRadius + 1
    );

    for (const collider of nearbyColliders) {
      if (collider.type === "floor") continue;

      const rot = collider.rotation;
      const isRotated = rot && rot.length >= 9 && (
        Math.abs(rot[0] - 1) > 1e-4 || Math.abs(rot[4] - 1) > 1e-4 || Math.abs(rot[8] - 1) > 1e-4 ||
        Math.abs(rot[1]) > 1e-4 || Math.abs(rot[2]) > 1e-4 || Math.abs(rot[3]) > 1e-4 ||
        Math.abs(rot[5]) > 1e-4 || Math.abs(rot[6]) > 1e-4 || Math.abs(rot[7]) > 1e-4
      );

      if (isRotated) {
        const cx = collider.partPosition ? collider.partPosition[0] : collider.center.x;
        const cy = collider.partPosition ? collider.partPosition[1] : collider.center.y;
        const cz = collider.partPosition ? collider.partPosition[2] : collider.center.z;
        const hx = ((collider.partSize ? collider.partSize[0] : collider.size.x) * 0.5) + cameraRadius;
        const hy = ((collider.partSize ? collider.partSize[1] : collider.size.y) * 0.5) + cameraRadius;
        const hz = ((collider.partSize ? collider.partSize[2] : collider.size.z) * 0.5) + cameraRadius;

        const dx = target.x - cx;
        const dy = target.y - cy;
        const dz = target.z - cz;
        const localOrigin = new THREE.Vector3(
          rot[0] * dx + rot[3] * dy + rot[6] * dz,
          rot[1] * dx + rot[4] * dy + rot[7] * dz,
          rot[2] * dx + rot[5] * dy + rot[8] * dz
        );
        const localDir = new THREE.Vector3(
          rot[0] * rayDir.x + rot[3] * rayDir.y + rot[6] * rayDir.z,
          rot[1] * rayDir.x + rot[4] * rayDir.y + rot[7] * rayDir.z,
          rot[2] * rayDir.x + rot[5] * rayDir.y + rot[8] * rayDir.z
        ).normalize();

        const localBox = new THREE.Box3(
          new THREE.Vector3(-hx, -hy, -hz),
          new THREE.Vector3(hx, hy, hz)
        );
        const localRay = new THREE.Ray(localOrigin, localDir);
        const localHit = new THREE.Vector3();

        if (localRay.intersectBox(localBox, localHit)) {
          const dist = localOrigin.distanceTo(localHit);
          if (dist < closestDistance) {
            closestDistance = dist;
          }
        }
      } else {
        // Expand collider slightly by camera margin
        const min = collider.min.clone().subScalar(cameraRadius);
        const max = collider.max.clone().addScalar(cameraRadius);
        const expandedBox = new THREE.Box3(min, max);
        const testBox = expandedBox.containsPoint(target) ? collider : expandedBox;

        if (ray.intersectBox(testBox, hitPoint)) {
          const dist = target.distanceTo(hitPoint);
          if (dist < closestDistance) {
            closestDistance = dist;
          }
        }
      }
    }

    const clampedDist = Math.max(this.minDistance, closestDistance);
    return target.clone().add(rayDir.multiplyScalar(clampedDist));
  }
}
