/**
 * Player movement, gravity, collision resolution, and animation blending.
 */
import * as THREE from "https://esm.sh/three@0.160.0";
import {
  getAnimationPose,
  composeAnimationLayers,
  blendPoses,
  clonePose,
  AnimationPriority
} from "./r6-rig.js";

export class PlayerController {
  constructor(rig, world, cameraController, soundManager = null) {
    this.rig = rig;
    this.world = world;
    this.cameraController = cameraController;
    this.soundManager = soundManager;

    this.walkSpeed = 16;
    this.gravity = -196.2;
    this.jumpHeight = 7.2;
    this.jumpForce = Math.sqrt(2 * Math.abs(this.gravity) * this.jumpHeight);
    this.playerRadius = 0.56;
    // Keep the collision capsule aligned with the visible R6 player.
    this.playerHeight = 5.25;
    this.maxStepHeight = 1.5;
    this.fallLimit = -18;
    this.fallSoundVelocityThreshold = -10;
    this.fallSoundDelay = 1;
    this.fallSoundTimer = 0;
    this.landingSoundSpeedThreshold = 65;

    this.position = new THREE.Vector3(0, 0, 0);
    this.velocity = new THREE.Vector3();
    this.yaw = 0;
    this.targetYaw = 0;
    this.isGrounded = true;
    this.isMoving = false;
    this.isDead = false;
    this.deathTimer = 0;
    this.maxHealth = 100;
    this.health = this.maxHealth;
    this.onHealthChange = null;
    this.isShiftLock = false;
    this.onShiftLockChange = null;
    this.inputEnabled = true;

    this.virtualInputX = 0;
    this.virtualInputY = 0;
    this.jumpRequested = false;
    this.idleAnimTime = 0;
    this.walkAnimTime = 0;
    this.jumpAnimTime = 0;
    this.fallAnimTime = 0;
    this.transitionAnimTime = 0;
    this.climbAnimTime = 0;
    this.walkBlendWeight = 0;
    this.jumpBlendWeight = 0;
    this.climbBlendWeight = 0;
    this.animationFadeDuration = 0.12;
    this.lastActiveAirPose = null;
    this.landingPose = null;
    this.landingTimer = 0;
    this.landingFadeDuration = 0.12;
    this.idleAnimData = null;
    this.walkAnimData = null;
    this.jumpAnimData = null;
    this.fallAnimData = null;
    this.transitionAnimData = null;
    this.climbAnimData = null;
    this.idleAnimPriority = AnimationPriority.Idle;
    this.walkAnimPriority = AnimationPriority.Movement;
    this.jumpAnimPriority = AnimationPriority.Action;
    this.fallAnimPriority = AnimationPriority.Action;
    this.transitionAnimPriority = AnimationPriority.Action;
    this.climbAnimPriority = AnimationPriority.Action;
    this.airPhase = "grounded";
    this.lastAirPhase = "fall";
    this.isClimbing = false;
    this.climbSpeed = 8;
    this.climbNormal = new THREE.Vector3();
    this.activeLadder = null;
    this.ladderRegrabCooldown = 0;
    // While climbing, forward/backward input is relative to the side of the
    // ladder the camera is looking at.
    this.ladderInputDirection = 1;
    this.eventController = new AbortController();

    this.initInputs();
    this.respawn();
  }

  setIdleAnimation(animData, priority = animData?.priority ?? AnimationPriority.Idle) {
    this.idleAnimData = animData;
    this.idleAnimPriority = priority;
    this.idleAnimTime = 0;
  }

  setWalkAnimation(animData, priority = animData?.priority ?? AnimationPriority.Movement) {
    this.walkAnimData = animData;
    this.walkAnimPriority = priority;
    this.walkAnimTime = 0;
  }

  setJumpAnimation(animData, priority = animData?.priority ?? AnimationPriority.Action) {
    this.jumpAnimData = animData;
    this.jumpAnimPriority = priority;
    this.jumpAnimTime = 0;
  }

  setFallAnimation(animData, priority = animData?.priority ?? AnimationPriority.Action) {
    this.fallAnimData = animData;
    this.fallAnimPriority = priority;
    this.fallAnimTime = 0;
  }

  setTransitionAnimation(
    animData,
    priority = animData?.priority ?? AnimationPriority.Action
  ) {
    this.transitionAnimData = animData;
    this.transitionAnimPriority = priority;
    this.transitionAnimTime = 0;
  }

  setClimbAnimation(
    animData,
    priority = animData?.priority ?? AnimationPriority.Action
  ) {
    this.climbAnimData = animData;
    this.climbAnimPriority = priority;
    this.climbAnimTime = 0;
  }

  setHealth(value) {
    const nextHealth = THREE.MathUtils.clamp(
      Number.isFinite(Number(value)) ? Number(value) : this.health,
      0,
      this.maxHealth
    );
    if (nextHealth === this.health) {
      this.onHealthChange?.(this.health, this.maxHealth);
      return;
    }

    this.health = nextHealth;
    this.onHealthChange?.(this.health, this.maxHealth);
  }

  toggleShiftLock() {
    this.setShiftLock(!this.isShiftLock);
  }

  setShiftLock(enabled) {
    this.isShiftLock = enabled;
    this.cameraController?.setShiftLock(enabled);
    if (this.onShiftLockChange) {
      this.onShiftLockChange(this.isShiftLock);
    }
  }

  isInputAllowed() {
    if (!this.inputEnabled) return false;
    if (window.__studioPlaytestActive && window.__studioViewMode === "server") return false;
    return true;
  }

  setInputEnabled(enabled) {
    this.inputEnabled = Boolean(enabled);
    if (this.inputEnabled && this.isInputAllowed()) return;

    this.keys.forward = false;
    this.keys.backward = false;
    this.keys.left = false;
    this.keys.right = false;
    this.keys.jump = false;
    this.virtualInputX = 0;
    this.virtualInputY = 0;
    this.jumpRequested = false;
  }

  initInputs() {
    this.keys = {
      forward: false,
      backward: false,
      left: false,
      right: false,
      jump: false
    };

    const signal = this.eventController.signal;

    window.addEventListener("keydown", (event) => {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) {
        return;
      }
      if (!this.isInputAllowed()) return;

      switch (event.code) {
        case "KeyW":
        case "ArrowUp":
          this.keys.forward = true;
          break;
        case "KeyS":
        case "ArrowDown":
          this.keys.backward = true;
          break;
        case "KeyA":
        case "ArrowLeft":
          this.keys.left = true;
          break;
        case "KeyD":
        case "ArrowRight":
          this.keys.right = true;
          break;
        case "Space":
          event.preventDefault();
          this.keys.jump = true;
          break;
        case "ShiftLeft":
        case "ShiftRight":
          if (!event.repeat) {
            this.toggleShiftLock();
          }
          break;
        case "KeyR":
          this.instantKill();
          break;
      }

      if (event.key === "Shift" && event.code !== "ShiftLeft" && event.code !== "ShiftRight") {
        if (!event.repeat) {
          this.toggleShiftLock();
        }
      }
    }, { signal });

    window.addEventListener("keyup", (event) => {
      if (!this.inputEnabled) return;

      switch (event.code) {
        case "KeyW":
        case "ArrowUp":
          this.keys.forward = false;
          break;
        case "KeyS":
        case "ArrowDown":
          this.keys.backward = false;
          break;
        case "KeyA":
        case "ArrowLeft":
          this.keys.left = false;
          break;
        case "KeyD":
        case "ArrowRight":
          this.keys.right = false;
          break;
        case "Space":
          this.keys.jump = false;
          break;
      }

    }, { signal });
  }

  dispose() {
    this.setInputEnabled(false);
    this.soundManager?.stopFootsteps();
    this.soundManager?.stopFalling();
    this.eventController.abort();
  }

  setVirtualInput(x, y) {
    if (!this.isInputAllowed()) return;
    this.virtualInputX = x;
    this.virtualInputY = y;
  }

  setVirtualJump(pressed) {
    if (!this.isInputAllowed()) return;
    this.keys.jump = pressed;
  }

  instantKill() {
    if (this.isDead) return;

    this.stopClimbing();
    this.setHealth(0);
    this.isDead = true;
    this.deathTimer = 3.5;
    this.jumpRequested = false;
    this.keys.jump = false;
    this.soundManager?.stopFootsteps();
    this.soundManager?.stopFalling();
    this.soundManager?.play("death", { volume: 0.75 });
    this.rig.startRagdoll(this.world.colliders, this.velocity);
  }

  update(delta) {
    const dt = Math.min(delta, 0.05);
    this.ladderRegrabCooldown = Math.max(0, this.ladderRegrabCooldown - dt);
    if (this.isDead) {
      this.rig.updateRagdoll(dt, this.world.colliders);
      const focusPos = this.rig.getDeathFocusPosition();
      if (focusPos) {
        this.position.copy(focusPos);
      }
      this.deathTimer -= dt;
      if (this.deathTimer <= 0 || (focusPos && focusPos.y < -45)) {
        this.rig.stopRagdoll();
        this.respawn(this.world?.getRandomSpawnPosition?.());
      }
      return;
    }

    let inputX = 0;
    let inputZ = 0;

    if (this.isInputAllowed()) {
      if (this.keys.left) inputX -= 1;
      if (this.keys.right) inputX += 1;
      if (this.keys.forward) inputZ -= 1;
      if (this.keys.backward) inputZ += 1;

      inputX += this.virtualInputX;
      inputZ -= this.virtualInputY;
    }

    const inputLength = Math.hypot(inputX, inputZ);
    this.isMoving = inputLength > 0.05;
    if (inputLength > 1) {
      inputX /= inputLength;
      inputZ /= inputLength;
    }

    const cameraYaw = this.cameraController.getYaw();
    const sinYaw = Math.sin(cameraYaw);
    const cosYaw = Math.cos(cameraYaw);

    if (this.isClimbing) {
      // Climbing mode handling
      if (this.keys.jump || this.jumpRequested) {
        // Jump off ladder: pushes upward and backward away from the ladder
        const pushX = this.climbNormal.x;
        const pushZ = this.climbNormal.z;
        this.position.addScaledVector(this.climbNormal, 0.3);
        this.stopClimbing();
        this.velocity.y = this.jumpForce;
        this.velocity.x = pushX * 24;
        this.velocity.z = pushZ * 24;
        this.isGrounded = false;
        this.jumpRequested = false;
        this.airPhase = "jump";
        this.jumpAnimTime = 0;
        this.soundManager?.play("jump", { volume: 0.5 });
      } else {
        this.resolveClimbMovement(dt);
      }
    } else {
      // Normal ground / airborne movement handling
      const moveDirection = new THREE.Vector3();

      if (this.isMoving) {
        moveDirection.set(
          inputX * cosYaw + inputZ * sinYaw,
          0,
          -inputX * sinYaw + inputZ * cosYaw
        ).normalize();
      }

      if (this.isShiftLock) {
        // In shift lock mode, the player turns in the direction the camera is looking
        this.targetYaw = Math.atan2(-sinYaw, -cosYaw);
        this.yaw = this.targetYaw;
      } else if (this.isMoving) {
        this.targetYaw = Math.atan2(moveDirection.x, moveDirection.z);
        let angleDelta = this.targetYaw - this.yaw;
        while (angleDelta < -Math.PI) angleDelta += Math.PI * 2;
        while (angleDelta > Math.PI) angleDelta -= Math.PI * 2;
        this.yaw += angleDelta * Math.min(1, dt * 16);
      }

      const targetVelocityX = moveDirection.x * this.walkSpeed;
      const targetVelocityZ = moveDirection.z * this.walkSpeed;
      const acceleration = this.isGrounded ? 24 : 8;
      const accelerationStep = Math.min(1, dt * acceleration);
      this.velocity.x += (targetVelocityX - this.velocity.x) * accelerationStep;
      this.velocity.z += (targetVelocityZ - this.velocity.z) * accelerationStep;

      if (this.isGrounded && (this.keys.jump || this.jumpRequested)) {
        this.velocity.y = this.jumpForce;
        this.isGrounded = false;
        this.jumpRequested = false;
        this.soundManager?.play("jump", { volume: 0.5 });
      }

      if (!this.isGrounded) {
        this.velocity.y = Math.max(this.velocity.y + this.gravity * dt, -110);
      }

      const wasGrounded = this.isGrounded;
      const preLandingVelocity = this.velocity.clone();

      this.resolveMovement(dt);

      if (!wasGrounded && this.isGrounded) {
        const landingSpeed = preLandingVelocity.length();
        if (
          preLandingVelocity.y < 0 &&
          landingSpeed >= this.landingSoundSpeedThreshold
        ) {
          this.soundManager?.play("landing", { volume: 0.55 });
        }
        if (this.lastActiveAirPose) {
          this.landingPose = clonePose(this.lastActiveAirPose);
          this.landingTimer = this.landingFadeDuration;
        }
      }

      // Check if player collided with a climbable structure based on gaps of multiple parts
      if (this.ladderRegrabCooldown <= 0) {
        const ladderContact = this.detectLadderGaps();
        if (ladderContact) {
          this.startClimbing(ladderContact);
        }
      }
    }

    if (this.position.y < this.fallLimit) {
      this.instantKill();
      // instantKill() creates detached ragdoll meshes and hides the animated
      // character rig. Do not continue into the live-player update below:
      // it restores rig.group.visible and would render the original avatar
      // together with its detached ragdoll copies.
      if (this.isDead) return;
    }

    this.updateFallingSound(dt);
    this.updateFootsteps();
    this.updateAnimation(dt);
    // Ragdolling temporarily hides the animated rig. Always restore the
    // normal avatar before applying the live controller transform so a
    // respawn or a delayed multiplayer update cannot leave the player
    // invisible while movement continues.
    this.rig.group.visible = true;
    this.rig.group.position.copy(this.position);
    // The source mesh is authored facing the opposite direction from movement.
    this.rig.group.rotation.y = this.yaw + Math.PI;
  }

  startClimbing(ladder) {
    this.isClimbing = true;
    this.activeLadder = ladder;
    this.climbNormal.copy(ladder.normal);
    this.ladderInputDirection = this.getLadderInputDirection();
    this.isGrounded = false;
    this.airPhase = "climbing";
    this.velocity.set(0, 0, 0);
    this.targetYaw = Math.atan2(-this.climbNormal.x, -this.climbNormal.z);
    this.yaw = this.targetYaw;
  }

  stopClimbing() {
    this.isClimbing = false;
    this.activeLadder = null;
    this.ladderInputDirection = 1;
  }

  getLadderInputDirection() {
    if (!this.cameraController || this.climbNormal.lengthSq() < 1e-6) {
      return 1;
    }

    const cameraYaw = this.cameraController.getYaw();
    // Horizontal direction from the camera toward what it is looking at.
    const cameraForward = new THREE.Vector3(
      -Math.sin(cameraYaw),
      0,
      -Math.cos(cameraYaw)
    );
    // The ladder's normal points from the ladder toward the player. When the
    // camera is looking at that face, forward input means climbing up. From
    // the opposite side, forward input means climbing down.
    const towardLadder = this.climbNormal.clone().negate().setY(0).normalize();
    return cameraForward.dot(towardLadder) >= 0 ? 1 : -1;
  }

  findLadderTopStandPosition(ladder) {
    if (!ladder) return null;

    const topLimit = (ladder.topSurfaceY ?? ladder.ladderMaxY) + 0.35;
    const minimumTop = ladder.ladderMaxY - 0.35;
    // Prefer a clear position beyond the ladder face. The inward candidates
    // are fallbacks for narrow top rungs that do not extend far enough out.
    const offsets = [0.42, 0.24, 0, -0.18, -0.4];
    const nearbyRadius = Math.max(4, this.playerRadius + 2);

    for (const offset of offsets) {
      const candidateX = this.position.x + this.climbNormal.x * offset;
      const candidateZ = this.position.z + this.climbNormal.z * offset;
      const ground = this.findGroundBelow(
        candidateX,
        candidateZ,
        topLimit
      );
      if (
        ground.height <= -Infinity ||
        ground.height < minimumTop ||
        ground.height > topLimit
      ) {
        continue;
      }

      const nearbyColliders = this.world.getNearbyColliders(
        new THREE.Vector3(candidateX, ground.height, candidateZ),
        nearbyRadius
      );
      const headY = ground.height + this.playerHeight;
      let hasHeadroom = true;
      for (const collider of nearbyColliders) {
        if (collider.type === "floor") continue;
        if (!this.colliderOverlapsXZ(
          collider,
          candidateX,
          candidateZ,
          this.playerRadius * 0.75
        )) {
          continue;
        }
        const bottomY = this.getColliderBottomAt(
          collider,
          candidateX,
          candidateZ,
          this.playerRadius * 0.75
        );
        if (
          bottomY > ground.height + 0.1 &&
          bottomY < headY
        ) {
          hasHeadroom = false;
          break;
        }
      }
      if (hasHeadroom) {
        return {
          x: candidateX,
          y: ground.height,
          z: candidateZ
        };
      }
    }

    return null;
  }

  isPotentialRung(c) {
    if (!c || c.type === "floor") return false;
    // Only block parts can form the rung stack. Rounded parts have their own
    // collision model and should never be mistaken for ladder rungs.
    if (this.getColliderShape(c) !== 1) return false;
    const size = c.partSize || [c.size.x, c.size.y, c.size.z];
    const minHoriz = Math.min(size[0], size[2]);
    const maxHoriz = Math.max(size[0], size[2]);
    return minHoriz <= 6.0 && maxHoriz <= 24.0 && size[1] <= 1.5;
  }

  detectLadderGaps() {
    if (!this.world?.colliders || this.world.colliders.length === 0) return null;

    const px = this.position.x;
    const py = this.position.y;
    const pz = this.position.z;
    const radius = this.playerRadius;
    const height = this.playerHeight;
    const margin = 0.45;
    const contactMargin = 0.12;
    const nearbyColliders = this.world.getNearbyColliders(
      this.position,
      Math.max(12, radius + margin + 1)
    );

    // Contact query volume around player. The broad query keeps this cheap,
    // but a candidate is only accepted below when the player is actually
    // beside one of its vertical faces.
    const touching = [];
    for (const collider of nearbyColliders) {
      if (!this.isPotentialRung(collider)) continue;

      const overlapX = (px + radius + margin > collider.min.x) && (px - radius - margin < collider.max.x);
      const overlapZ = (pz + radius + margin > collider.min.z) && (pz - radius - margin < collider.max.z);
      const overlapY =
        py + height > collider.min.y - contactMargin &&
        py < collider.max.y + contactMargin;

      if (overlapX && overlapY && overlapZ) {
        touching.push(collider);
      }
    }

    if (touching.length === 0) return null;

    // Check if touching parts themselves or parts in their column have vertical
    // gaps. A ladder is made from parts that share a face and overlap across
    // the ladder's width. Center-distance grouping is too permissive here: it
    // can pull in a nearby platform or a different wall and make its gap look
    // like a ladder gap.
    for (const touched of touching) {
      // Pick only an actually contacted vertical face. Merely being below
      // the part (or inside its horizontal projection) must not start a
      // climb. The lateral overlap uses the player's radius so corner
      // contacts remain valid without the old large air-gap margin.
      const faceContacts = [];
      const lateralOverlaps = {
        x: pz + radius > touched.min.z && pz - radius < touched.max.z,
        z: px + radius > touched.min.x && px - radius < touched.max.x
      };
      if (
        lateralOverlaps.x &&
        px >= touched.max.x &&
        px - touched.max.x <= radius + contactMargin
      ) {
        faceContacts.push({ axis: "x", side: 1, distance: px - touched.max.x });
      }
      if (
        lateralOverlaps.x &&
        px <= touched.min.x &&
        touched.min.x - px <= radius + contactMargin
      ) {
        faceContacts.push({ axis: "x", side: -1, distance: touched.min.x - px });
      }
      if (
        lateralOverlaps.z &&
        pz >= touched.max.z &&
        pz - touched.max.z <= radius + contactMargin
      ) {
        faceContacts.push({ axis: "z", side: 1, distance: pz - touched.max.z });
      }
      if (
        lateralOverlaps.z &&
        pz <= touched.min.z &&
        touched.min.z - pz <= radius + contactMargin
      ) {
        faceContacts.push({ axis: "z", side: -1, distance: touched.min.z - pz });
      }
      if (faceContacts.length === 0) continue;

      faceContacts.sort((a, b) => a.distance - b.distance);
      const { axis, side } = faceContacts[0];
      const latAxis = axis === "z" ? "x" : "z";
      const normal = new THREE.Vector3();
      normal[axis] = side;

      const faceCoord = side > 0 ? touched.max[axis] : touched.min[axis];
      const faceTolerance = 0.35;
      const touchedLatMin = touched.min[latAxis];
      const touchedLatMax = touched.max[latAxis];
      const playerLatCoord = axis === "z" ? px : pz;
      const playerLatMin = playerLatCoord - radius;
      const playerLatMax = playerLatCoord + radius;

      // Only include parts whose relevant face is on the same plane and whose
      // lateral span really overlaps the contacted part. This preserves gaps
      // between separate parts instead of treating nearby centers as one run.
      const columnParts = nearbyColliders.filter((c) => {
        if (!this.isPotentialRung(c)) return false;

        const candidateFace = side > 0 ? c.max[axis] : c.min[axis];
        const sameFaceThickness =
          Math.abs(c.size[axis] - touched.size[axis]) <= 0.25;
        const sameRungWidth =
          Math.abs(c.size[latAxis] - touched.size[latAxis]) <= 0.5;
        const lateralOverlap =
          Math.min(c.max[latAxis], touchedLatMax) -
          Math.max(c.min[latAxis], touchedLatMin);
        const playerLateralOverlap =
          Math.min(c.max[latAxis], playerLatMax) -
          Math.max(c.min[latAxis], playerLatMin);
        return (
          Math.abs(candidateFace - faceCoord) <= faceTolerance &&
          sameFaceThickness &&
          sameRungWidth &&
          lateralOverlap > 0.05 &&
          playerLateralOverlap > 0.05
        );
      });

      if (columnParts.length < 2) continue;

      columnParts.sort((a, b) => a.min.y - b.min.y);

      // Merge the vertical coverage before checking gaps. Looking only at
      // adjacent sorted parts can report a false gap when another overlapping
      // part fills it.
      const minimumGap = 0.18;
      const maximumGap = 1.1;
      const gapEpsilon = 0.03;
      let coveredThrough = columnParts[0].max.y;
      let coverageParts = [columnParts[0]];
      let contactGapFound = false;
      const validGapSizes = [];
      for (let i = 1; i < columnParts.length; i++) {
        const part = columnParts[i];
        const gap = part.min.y - coveredThrough;
        if (gap >= minimumGap && gap <= maximumGap) {
          // A gap elsewhere in the column must not make a solid contacted
          // part climbable. The contacted rung must be one of the two
          // surfaces that bounds this particular gap.
          const touchesContact =
            part === touched || coverageParts.includes(touched);
          const gapIsBlocked = nearbyColliders.some((c) => {
            if (c.type === "floor") return false;

            const candidateFace = side > 0 ? c.max[axis] : c.min[axis];
            const lateralOverlap =
              Math.min(c.max[latAxis], playerLatMax) -
              Math.max(c.min[latAxis], playerLatMin);
            const fillsGap =
              c.min.y < part.min.y - gapEpsilon &&
              c.max.y > coveredThrough + gapEpsilon;

            return (
              Math.abs(candidateFace - faceCoord) <= faceTolerance &&
              lateralOverlap > 0.05 &&
              fillsGap
            );
          });

          if (!gapIsBlocked) {
            validGapSizes.push(gap);
            if (touchesContact) contactGapFound = true;
          }
        }

        if (part.max.y > coveredThrough + gapEpsilon) {
          coveredThrough = part.max.y;
          coverageParts = [part];
        } else if (Math.abs(part.max.y - coveredThrough) <= gapEpsilon) {
          coverageParts.push(part);
        }
      }

      // One accidental separation is not a rung system. Real rungs produce a
      // repeated gap pattern, while ordinary geometry commonly has one-off
      // seams or floor-sized gaps.
      if (validGapSizes.length < 2 || !contactGapFound) continue;
      const smallestGap = Math.min(...validGapSizes);
      const largestGap = Math.max(...validGapSizes);
      if (largestGap - smallestGap > 0.3) continue;

      // Use the contacted face, not the outermost face from every nearby part.
      // A platform behind a ladder must not move the player's climbing plane.
      const surfaceCoord = faceCoord;
      const ladderMinY = Math.min(...columnParts.map((p) => p.min.y));
      const ladderMaxY = Math.max(...columnParts.map((p) => p.max.y));
      const ladderMinLateral = Math.min(...columnParts.map((p) => p.min[latAxis]));
      const ladderMaxLateral = Math.max(...columnParts.map((p) => p.max[latAxis]));

      // A player cannot use the narrow edge of a rung as a ladder face. This
      // also prevents a thin part from looking climbable just because a
      // separate stack happens to have gaps above and below it.
      if (ladderMaxLateral - ladderMinLateral < radius * 1.5) continue;

      let topSurfaceY = ladderMaxY;
      let topSupport = null;

      // A top platform often has a different depth from the rungs, so it is
      // intentionally not part of the climbing column. Keep its walkable top
      // available for the top dismount without allowing it to alter the
      // ladder face or manufacture a gap.
      for (const c of nearbyColliders) {
        if (c.type === "floor" || c.max.y <= topSurfaceY) continue;
        if (c.min.y < ladderMaxY - 0.05 || c.min.y > ladderMaxY + 1.25) continue;

        const lateralOverlap =
          Math.min(c.max[latAxis], ladderMaxLateral) -
          Math.max(c.min[latAxis], ladderMinLateral);
        const surfaceOverlap =
          surfaceCoord >= c.min[axis] - radius &&
          surfaceCoord <= c.max[axis] + radius;
        if (lateralOverlap > 0.05 && surfaceOverlap) {
          topSurfaceY = c.max.y;
          topSupport = c;
        }
      }

      return {
        normal,
        axis,
        lateralAxis: latAxis,
        surfaceCoord,
        ladderMinY,
        ladderMaxY,
        ladderMinLateral,
        ladderMaxLateral,
        topSurfaceY,
        topSupport,
        parts: columnParts
      };
    }

    return null;
  }

  resolveClimbMovement(dt) {
    if (!this.activeLadder) {
      this.stopClimbing();
      return;
    }

    const ladder = this.activeLadder;
    const climbSpeed = this.climbSpeed || 8;
    // Camera rotation can change while the player is on the ladder, so keep
    // the climb direction tied to the current view.
    this.ladderInputDirection = this.getLadderInputDirection();

    // Up / Down vertical climbing input
    let climbDirY = 0;
    if (this.keys.forward || this.virtualInputY > 0.05) climbDirY += 1;
    if (this.keys.backward || this.virtualInputY < -0.05) climbDirY -= 1;
    climbDirY *= this.ladderInputDirection;

    let inputScaleY = 1;
    if (Math.abs(this.virtualInputY) > 0.05) {
      inputScaleY = Math.abs(this.virtualInputY);
    }

    const targetVelocityY = climbDirY * climbSpeed * inputScaleY;
    const accelStep = Math.min(1, dt * 24);
    this.velocity.y += (targetVelocityY - this.velocity.y) * accelStep;

    // Ladders only support vertical movement. Clear any horizontal momentum
    // so left/right input cannot slide the player along a rung.
    this.velocity.x = 0;
    this.velocity.z = 0;

    // Apply movement
    this.position.y += this.velocity.y * dt;
    this.position.x += this.velocity.x * dt;
    this.position.z += this.velocity.z * dt;

    // Constrain player position to the climbing surface along the normal
    const latAxis = ladder.lateralAxis;
    const mainAxis = ladder.axis;
    if (mainAxis === "z") {
      this.position.z = ladder.surfaceCoord + this.climbNormal.z * (this.playerRadius + 0.02);
    } else {
      this.position.x = ladder.surfaceCoord + this.climbNormal.x * (this.playerRadius + 0.02);
    }

    // Dismount before ceiling resolution. A top platform can overlap the
    // player's head while the last rung is still below it; waiting until
    // after the ceiling check traps the player under that platform. Search
    // around the ladder edge so the feet land on the actual top surface,
    // rather than assuming the ladder's detected max Y is walkable.
    if (
      this.position.y >= ladder.ladderMaxY - 0.5 &&
      (climbDirY > 0 || this.velocity.y > 0.2)
    ) {
      const standPosition = this.findLadderTopStandPosition(ladder);
      if (standPosition) {
        this.position.set(
          standPosition.x,
          standPosition.y + 0.06,
          standPosition.z
        );
        this.position.addScaledVector(this.climbNormal, 0.12);
        this.stopClimbing();
        this.isGrounded = true;
        this.velocity.set(0, 0, 0);
        this.ladderRegrabCooldown = 0.25;
        return;
      }
    }

    // Check ceiling collision above head
    const headY = this.position.y + this.playerHeight;
    const nearbyColliders = this.world.getNearbyColliders(this.position, 4);
    for (const col of nearbyColliders) {
      if (col.type === "floor") continue;
      if (col === ladder.topSupport) continue;
      const overlapsXZ = this.colliderOverlapsXZ(
        col,
        this.position.x,
        this.position.z,
        this.playerRadius * 0.75
      );
      const bottomY = overlapsXZ
        ? this.getColliderBottomAt(
            col,
            this.position.x,
            this.position.z,
            this.playerRadius * 0.75
          )
        : Infinity;
      if (overlapsXZ && headY > bottomY && this.position.y < bottomY) {
        this.position.y = bottomY - this.playerHeight;
        this.velocity.y = 0;
        break;
      }
    }

    // Bottom dismount: reaching the floor
    const ground = this.findGroundBelow(this.position.x, this.position.z, this.position.y + 0.3);
    if (ground.height > -Infinity && this.position.y <= ground.height + 0.15 && climbDirY < 0) {
      this.position.y = ground.height;
      this.stopClimbing();
      this.isGrounded = true;
      this.velocity.set(0, 0, 0);
      return;
    }

    // Lateral dismount: player moved off the sides of the ladder
    const playerLatCoord = this.position[latAxis];
    if (
      playerLatCoord < ladder.ladderMinLateral - this.playerRadius * 0.8 ||
      playerLatCoord > ladder.ladderMaxLateral + this.playerRadius * 0.8
    ) {
      this.stopClimbing();
      this.isGrounded = false;
      return;
    }

    // Falloff if far out of vertical bounds
    if (this.position.y < ladder.ladderMinY - 1.5 || this.position.y > ladder.ladderMaxY + 2.5) {
      this.stopClimbing();
      this.isGrounded = false;
      return;
    }

    // Keep facing aligned into the ladder
    this.targetYaw = Math.atan2(-this.climbNormal.x, -this.climbNormal.z);
    this.yaw = this.targetYaw;
  }

  updateFootsteps() {
    if (this.isClimbing) {
      const climbSpeed = Math.max(
        Math.abs(this.velocity.y),
        Math.hypot(this.velocity.x, this.velocity.z)
      );
      if (climbSpeed > 0.35) {
        this.soundManager?.startFootsteps(
          climbSpeed,
          this.climbSpeed || this.walkSpeed,
          0.32,
          0.5
        );
      } else {
        this.soundManager?.stopFootsteps();
      }
      return;
    }

    const horizontalSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    const isWalking =
      this.isGrounded && this.isMoving && horizontalSpeed > 0.35;

    if (!isWalking) {
      this.soundManager?.stopFootsteps();
      return;
    }

    this.soundManager?.startFootsteps(horizontalSpeed, this.walkSpeed);
  }

  updateFallingSound(dt) {
    if (this.isClimbing || this.isGrounded || this.velocity.y >= 0) {
      this.fallSoundTimer = 0;
      this.soundManager?.stopFalling();
      return;
    }

    this.fallSoundTimer += dt;
    const isFalling =
      this.velocity.y < this.fallSoundVelocityThreshold &&
      this.fallSoundTimer >= this.fallSoundDelay;
    if (isFalling) {
      this.soundManager?.startFalling();
    } else {
      this.soundManager?.stopFalling();
    }
  }

  getColliderShape(collider) {
    const shape = Number(collider?.shape);
    return shape === 0 || shape === 2 ? shape : 1;
  }

  isColliderRotated(collider) {
    const r = collider?.rotation;
    if (!r || r.length < 9) return false;
    return (
      Math.abs(r[0] - 1) > 1e-4 ||
      Math.abs(r[4] - 1) > 1e-4 ||
      Math.abs(r[8] - 1) > 1e-4 ||
      Math.abs(r[1]) > 1e-4 ||
      Math.abs(r[2]) > 1e-4 ||
      Math.abs(r[3]) > 1e-4 ||
      Math.abs(r[5]) > 1e-4 ||
      Math.abs(r[6]) > 1e-4 ||
      Math.abs(r[7]) > 1e-4
    );
  }

  getColliderCenter(collider) {
    if (collider.partPosition && Array.isArray(collider.partPosition)) {
      return {
        x: collider.partPosition[0],
        y: collider.partPosition[1],
        z: collider.partPosition[2]
      };
    }
    return {
      x: collider.center.x,
      y: collider.center.y,
      z: collider.center.z
    };
  }

  getColliderHalfExtents(collider) {
    if (collider.partSize && Array.isArray(collider.partSize)) {
      return {
        x: collider.partSize[0] * 0.5,
        y: collider.partSize[1] * 0.5,
        z: collider.partSize[2] * 0.5
      };
    }
    return {
      x: collider.size.x * 0.5,
      y: collider.size.y * 0.5,
      z: collider.size.z * 0.5
    };
  }

  worldToLocal(collider, wx, wy, wz) {
    const center = this.getColliderCenter(collider);
    const dx = wx - center.x;
    const dy = wy - center.y;
    const dz = wz - center.z;
    const r = collider.rotation;
    if (!r || !this.isColliderRotated(collider)) {
      return { x: dx, y: dy, z: dz };
    }
    return {
      x: r[0] * dx + r[3] * dy + r[6] * dz,
      y: r[1] * dx + r[4] * dy + r[7] * dz,
      z: r[2] * dx + r[5] * dy + r[8] * dz
    };
  }

  localToWorld(collider, lx, ly, lz) {
    const center = this.getColliderCenter(collider);
    const r = collider.rotation;
    if (!r || !this.isColliderRotated(collider)) {
      return { x: center.x + lx, y: center.y + ly, z: center.z + lz };
    }
    return {
      x: center.x + r[0] * lx + r[1] * ly + r[2] * lz,
      y: center.y + r[3] * lx + r[4] * ly + r[5] * lz,
      z: center.z + r[6] * lx + r[7] * ly + r[8] * lz
    };
  }

  localVectorToWorld(collider, lvx, lvy, lvz) {
    const r = collider.rotation;
    if (!r || !this.isColliderRotated(collider)) {
      return { x: lvx, y: lvy, z: lvz };
    }
    return {
      x: r[0] * lvx + r[1] * lvy + r[2] * lvz,
      y: r[3] * lvx + r[4] * lvy + r[5] * lvz,
      z: r[6] * lvx + r[7] * lvy + r[8] * lvz
    };
  }

  isVerticalCylinder(collider) {
    if (this.getColliderShape(collider) !== 2 || !collider.rotation) return false;
    // Roblox cylinders use local X as their axis. The first column of the
    // rotation matrix is that axis in world space.
    return Math.abs(collider.rotation[3]) > 0.9;
  }

  isRoundedCollider(collider) {
    const shape = this.getColliderShape(collider);
    return shape === 0 || (shape === 2 && this.isVerticalCylinder(collider));
  }

  getRoundedColliderRadius(collider) {
    const size = collider.partSize || [collider.size.x, collider.size.y, collider.size.z];
    if (this.getColliderShape(collider) === 0) {
      return Math.max(size[0], size[1], size[2]) * 0.5;
    }
    // For a cylinder whose local X axis is vertical, local Y/Z form the
    // horizontal circular section.
    return Math.max(size[1], size[2]) * 0.5;
  }

  getClosestPointOnCollider(collider, wx, wy, wz) {
    const shape = this.getColliderShape(collider);
    const half = this.getColliderHalfExtents(collider);
    const local = this.worldToLocal(collider, wx, wy, wz);

    let clx = local.x;
    let cly = local.y;
    let clz = local.z;
    let isInside = false;

    if (shape === 0) {
      // Sphere
      const radius = this.getRoundedColliderRadius(collider);
      const len = Math.hypot(local.x, local.y, local.z);
      if (len <= radius) {
        isInside = true;
      }
      if (len > 0) {
        const scale = isInside ? 1 : radius / len;
        clx = local.x * scale;
        cly = local.y * scale;
        clz = local.z * scale;
      } else {
        cly = radius;
      }
    } else if (shape === 2) {
      // Cylinder: local X is cylinder axis, circular in local YZ
      const radius = Math.max(half.y, half.z);
      clx = THREE.MathUtils.clamp(local.x, -half.x, half.x);
      const lenYZ = Math.hypot(local.y, local.z);
      if (lenYZ <= radius && Math.abs(local.x) <= half.x) {
        isInside = true;
      }
      if (lenYZ > 0) {
        const scaleYZ = isInside ? 1 : radius / lenYZ;
        cly = local.y * scaleYZ;
        clz = local.z * scaleYZ;
      }
    } else {
      // Box (OBB or AABB)
      clx = THREE.MathUtils.clamp(local.x, -half.x, half.x);
      cly = THREE.MathUtils.clamp(local.y, -half.y, half.y);
      clz = THREE.MathUtils.clamp(local.z, -half.z, half.z);

      if (
        Math.abs(local.x) < half.x &&
        Math.abs(local.y) < half.y &&
        Math.abs(local.z) < half.z
      ) {
        isInside = true;
        const dxFace = half.x - Math.abs(local.x);
        const dyFace = half.y - Math.abs(local.y);
        const dzFace = half.z - Math.abs(local.z);
        const minD = Math.min(dxFace, dyFace, dzFace);
        if (minD === dxFace) {
          clx = Math.sign(local.x || 1) * half.x;
        } else if (minD === dyFace) {
          cly = Math.sign(local.y || 1) * half.y;
        } else {
          clz = Math.sign(local.z || 1) * half.z;
        }
      }
    }

    const worldPoint = this.localToWorld(collider, clx, cly, clz);
    return {
      x: worldPoint.x,
      y: worldPoint.y,
      z: worldPoint.z,
      localX: clx,
      localY: cly,
      localZ: clz,
      isInside
    };
  }

  getColliderVerticalInterval(collider, px, pz) {
    const shape = this.getColliderShape(collider);
    const center = this.getColliderCenter(collider);
    const half = this.getColliderHalfExtents(collider);
    const r = collider.rotation;

    if (shape === 0) {
      // Sphere
      const radius = this.getRoundedColliderRadius(collider);
      const dx = px - center.x;
      const dz = pz - center.z;
      const d2 = dx * dx + dz * dz;
      if (d2 <= radius * radius) {
        const dy = Math.sqrt(radius * radius - d2);
        return {
          yMin: center.y - dy,
          yMax: center.y + dy,
          normal: { x: dx / (radius || 1), y: dy / (radius || 1), z: dz / (radius || 1) }
        };
      }
      return null;
    }

    if (!r || !this.isColliderRotated(collider)) {
      // Axis-aligned Box / Cylinder
      if (
        px >= center.x - half.x - 1e-4 &&
        px <= center.x + half.x + 1e-4 &&
        pz >= center.z - half.z - 1e-4 &&
        pz <= center.z + half.z + 1e-4
      ) {
        return {
          yMin: center.y - half.y,
          yMax: center.y + half.y,
          normal: { x: 0, y: 1, z: 0 }
        };
      }
      return null;
    }

    // Rotated Box (shape === 1) or Cylinder (shape === 2)
    const dx0 = px - center.x;
    const dz0 = pz - center.z;
    const lx0 = r[0] * dx0 + r[6] * dz0;
    const kx = r[3];
    const ly0 = r[1] * dx0 + r[7] * dz0;
    const ky = r[4];
    const lz0 = r[2] * dx0 + r[8] * dz0;
    const kz = r[5];

    let tMin = -Infinity;
    let tMax = Infinity;

    // X-slab
    if (Math.abs(kx) > 1e-6) {
      const t1 = (-half.x - lx0) / kx;
      const t2 = (half.x - lx0) / kx;
      tMin = Math.max(tMin, Math.min(t1, t2));
      tMax = Math.min(tMax, Math.max(t1, t2));
    } else if (Math.abs(lx0) > half.x + 1e-4) {
      return null;
    }

    if (shape === 1) {
      // Box Y-slab
      if (Math.abs(ky) > 1e-6) {
        const t1 = (-half.y - ly0) / ky;
        const t2 = (half.y - ly0) / ky;
        tMin = Math.max(tMin, Math.min(t1, t2));
        tMax = Math.min(tMax, Math.max(t1, t2));
      } else if (Math.abs(ly0) > half.y + 1e-4) {
        return null;
      }

      // Box Z-slab
      if (Math.abs(kz) > 1e-6) {
        const t1 = (-half.z - lz0) / kz;
        const t2 = (half.z - lz0) / kz;
        tMin = Math.max(tMin, Math.min(t1, t2));
        tMax = Math.min(tMax, Math.max(t1, t2));
      } else if (Math.abs(lz0) > half.z + 1e-4) {
        return null;
      }
    } else if (shape === 2) {
      // Cylinder in YZ cross section
      const rc = Math.max(half.y, half.z);
      const A = ky * ky + kz * kz;
      const B = ly0 * ky + lz0 * kz;
      const C = ly0 * ly0 + lz0 * lz0 - rc * rc;
      if (A > 1e-6) {
        const disc = B * B - A * C;
        if (disc < 0) return null;
        const s = Math.sqrt(disc);
        tMin = Math.max(tMin, (-B - s) / A);
        tMax = Math.min(tMax, (-B + s) / A);
      } else if (C > 1e-4) {
        return null;
      }
    }

    if (tMin <= tMax + 1e-4) {
      const yMax = center.y + tMax;
      const yMin = center.y + tMin;

      // Compute local normal at tMax
      const lx = lx0 + kx * tMax;
      const ly = ly0 + ky * tMax;
      const lz = lz0 + kz * tMax;
      let nx = 0, ny = 1, nz = 0;
      if (shape === 1) {
        const fx = Math.abs(Math.abs(lx) - half.x);
        const fy = Math.abs(Math.abs(ly) - half.y);
        const fz = Math.abs(Math.abs(lz) - half.z);
        const minF = Math.min(fx, fy, fz);
        if (minF === fx) {
          nx = Math.sign(lx || 1); ny = 0; nz = 0;
        } else if (minF === fy) {
          nx = 0; ny = Math.sign(ly || 1); nz = 0;
        } else {
          nx = 0; ny = 0; nz = Math.sign(lz || 1);
        }
      } else {
        const lenYZ = Math.hypot(ly, lz) || 1;
        nx = 0; ny = ly / lenYZ; nz = lz / lenYZ;
      }
      const worldNorm = this.localVectorToWorld(collider, nx, ny, nz);
      const normLen = Math.hypot(worldNorm.x, worldNorm.y, worldNorm.z) || 1;
      let wnx = worldNorm.x / normLen;
      let wny = worldNorm.y / normLen;
      let wnz = worldNorm.z / normLen;
      if (wny < 0) {
        wnx = -wnx; wny = -wny; wnz = -wnz;
      }
      return {
        yMin,
        yMax,
        normal: { x: wnx, y: wny, z: wnz }
      };
    }

    return null;
  }

  colliderOverlapsXZ(collider, px, pz, radius) {
    // Broadphase test against expanded AABB
    if (
      px + radius < collider.min.x - 0.05 ||
      px - radius > collider.max.x + 0.05 ||
      pz + radius < collider.min.z - 0.05 ||
      pz - radius > collider.max.z + 0.05
    ) {
      return false;
    }

    if (this.isRoundedCollider(collider)) {
      const center = this.getColliderCenter(collider);
      const dx = px - center.x;
      const dz = pz - center.z;
      const combinedRadius = this.getRoundedColliderRadius(collider) + radius;
      return dx * dx + dz * dz < combinedRadius * combinedRadius;
    }

    if (!this.isColliderRotated(collider)) {
      return (
        px + radius > collider.min.x &&
        px - radius < collider.max.x &&
        pz + radius > collider.min.z &&
        pz - radius < collider.max.z
      );
    }

    return this.getColliderTopAt(collider, px, pz, radius) > -Infinity;
  }

  getColliderHorizontalBoundaries(collider, lateralCoord, radius, axis) {
    if (this.isRoundedCollider(collider)) {
      const center = this.getColliderCenter(collider);
      const lateralAxis = axis === "x" ? "z" : "x";
      const lateralDelta = lateralCoord - center[lateralAxis];
      const combinedRadius = this.getRoundedColliderRadius(collider) + radius;
      const remaining = combinedRadius * combinedRadius - lateralDelta * lateralDelta;
      if (remaining <= 0) return null;

      const halfSpan = Math.sqrt(remaining);
      return {
        min: center[axis] - halfSpan,
        max: center[axis] + halfSpan
      };
    }

    return {
      min: collider.min[axis] - radius,
      max: collider.max[axis] + radius
    };
  }

  getColliderTopAt(collider, px, pz, supportRadius = 0) {
    if (this.isRoundedCollider(collider)) {
      const shapeRadius = this.getRoundedColliderRadius(collider);
      const center = this.getColliderCenter(collider);
      const distance = Math.hypot(px - center.x, pz - center.z);
      const radialDistance = Math.max(0, distance - supportRadius);
      if (radialDistance >= shapeRadius) return -Infinity;
      return center.y + Math.sqrt(shapeRadius ** 2 - radialDistance ** 2);
    }

    if (!this.isColliderRotated(collider)) {
      if (this.colliderOverlapsXZ(collider, px, pz, supportRadius)) {
        return collider.max.y;
      }
      return -Infinity;
    }

    if (
      px < collider.min.x - supportRadius - 0.05 ||
      px > collider.max.x + supportRadius + 0.05 ||
      pz < collider.min.z - supportRadius - 0.05 ||
      pz > collider.max.z + supportRadius + 0.05
    ) {
      return -Infinity;
    }

    let highest = -Infinity;
    const centerInt = this.getColliderVerticalInterval(collider, px, pz);
    if (centerInt) {
      highest = centerInt.yMax;
    }

    if (supportRadius > 0.05) {
      const sr = supportRadius * 0.75;
      const samples = [
        [px + sr, pz],
        [px - sr, pz],
        [px, pz + sr],
        [px, pz - sr],
        [px + sr * 0.7, pz + sr * 0.7],
        [px - sr * 0.7, pz + sr * 0.7],
        [px + sr * 0.7, pz - sr * 0.7],
        [px - sr * 0.7, pz - sr * 0.7]
      ];
      for (let i = 0; i < samples.length; i++) {
        const sInt = this.getColliderVerticalInterval(collider, samples[i][0], samples[i][1]);
        if (sInt && sInt.yMax > highest) {
          highest = sInt.yMax;
        }
      }
    }

    return highest;
  }

  getColliderBottomAt(collider, px, pz, supportRadius = 0) {
    if (this.isRoundedCollider(collider)) {
      const shapeRadius = this.getRoundedColliderRadius(collider);
      const center = this.getColliderCenter(collider);
      const distance = Math.hypot(px - center.x, pz - center.z);
      const radialDistance = Math.max(0, distance - supportRadius);
      if (radialDistance >= shapeRadius) return Infinity;
      return center.y - Math.sqrt(shapeRadius ** 2 - radialDistance ** 2);
    }

    if (!this.isColliderRotated(collider)) {
      if (this.colliderOverlapsXZ(collider, px, pz, supportRadius)) {
        return collider.min.y;
      }
      return Infinity;
    }

    if (
      px < collider.min.x - supportRadius - 0.05 ||
      px > collider.max.x + supportRadius + 0.05 ||
      pz < collider.min.z - supportRadius - 0.05 ||
      pz > collider.max.z + supportRadius + 0.05
    ) {
      return Infinity;
    }

    let lowest = Infinity;
    const centerInt = this.getColliderVerticalInterval(collider, px, pz);
    if (centerInt) {
      lowest = centerInt.yMin;
    }

    if (supportRadius > 0.05) {
      const sr = supportRadius * 0.75;
      const samples = [
        [px + sr, pz],
        [px - sr, pz],
        [px, pz + sr],
        [px, pz - sr],
        [px + sr * 0.7, pz + sr * 0.7],
        [px - sr * 0.7, pz + sr * 0.7],
        [px + sr * 0.7, pz - sr * 0.7],
        [px - sr * 0.7, pz - sr * 0.7]
      ];
      for (let i = 0; i < samples.length; i++) {
        const sInt = this.getColliderVerticalInterval(collider, samples[i][0], samples[i][1]);
        if (sInt && sInt.yMin < lowest) {
          lowest = sInt.yMin;
        }
      }
    }

    return lowest;
  }

  resolveObstacleCollision(collider, px, pz, bottomY, topY, radius) {
    if (
      px + radius < collider.min.x ||
      px - radius > collider.max.x ||
      pz + radius < collider.min.z ||
      pz - radius > collider.max.z
    ) {
      return null;
    }
    if (topY < collider.min.y || bottomY > collider.max.y) {
      return null;
    }

    // If the top surface of this collider at player position is within step height, it is walkable ground, not an obstacle
    const topAtPlayer = this.getColliderTopAt(collider, px, pz, radius);
    if (topAtPlayer > -Infinity && topAtPlayer <= bottomY + 0.1) {
      return null;
    }

    if (!this.isColliderRotated(collider) && !this.isRoundedCollider(collider)) {
      const minX = collider.min.x - radius;
      const maxX = collider.max.x + radius;
      const minZ = collider.min.z - radius;
      const maxZ = collider.max.z + radius;

      if (px > minX && px < maxX && pz > minZ && pz < maxZ) {
        const penLeft = px - minX;
        const penRight = maxX - px;
        const penBack = pz - minZ;
        const penFront = maxZ - pz;

        const minPen = Math.min(penLeft, penRight, penBack, penFront);
        if (minPen === penLeft) {
          return { nx: -1, nz: 0, pen: penLeft };
        } else if (minPen === penRight) {
          return { nx: 1, nz: 0, pen: penRight };
        } else if (minPen === penBack) {
          return { nx: 0, nz: -1, pen: penBack };
        } else {
          return { nx: 0, nz: 1, pen: penFront };
        }
      }
      return null;
    }

    const yMid = THREE.MathUtils.clamp(collider.center.y, bottomY, topY);
    let closest = this.getClosestPointOnCollider(collider, px, yMid, pz);
    const yRefined = THREE.MathUtils.clamp(closest.y, bottomY, topY);
    if (Math.abs(yRefined - yMid) > 0.05) {
      closest = this.getClosestPointOnCollider(collider, px, yRefined, pz);
    }

    if (closest.y < bottomY - 0.1 || closest.y > topY + 0.1) {
      return null;
    }

    const dx = px - closest.x;
    const dz = pz - closest.z;
    const distSq = dx * dx + dz * dz;

    if (closest.isInside || distSq < radius * radius) {
      const dist = Math.sqrt(distSq);
      let nx = 0, nz = 0;
      let pen = 0;

      if (dist > 1e-4) {
        nx = dx / dist;
        nz = dz / dist;
        pen = radius - dist;
      } else {
        const norm = this.localVectorToWorld(
          collider,
          Math.sign(closest.localX || 1),
          0,
          Math.sign(closest.localZ || 1)
        );
        const normLen = Math.hypot(norm.x, norm.z) || 1;
        nx = norm.x / normLen;
        nz = norm.z / normLen;
        pen = radius;
      }

      return { nx, nz, pen, closestY: closest.y };
    }

    return null;
  }

  resolveMovement(dt) {
    const totalDist = Math.max(
      Math.hypot(this.velocity.x, this.velocity.z) * dt,
      Math.abs(this.velocity.y) * dt
    );
    const subSteps = Math.max(1, Math.min(8, Math.ceil(totalDist / 0.12)));
    const subDt = dt / subSteps;

    for (let step = 0; step < subSteps; step++) {
      this.resolveMovementSubstep(subDt);
    }
  }

  resolveMovementSubstep(dt) {
    const radius = this.playerRadius;
    const groundRadius = this.playerRadius * 0.75;
    const height = this.playerHeight;
    const stepHeight = this.maxStepHeight;
    const nearbyColliders = this.world.getNearbyColliders(
      this.position,
      Math.max(4, Math.abs(this.velocity.x * dt) + Math.abs(this.velocity.z * dt) + 2)
    );

    // 1. Horizontal Movement & Obstacle Collision (Rotated & Axis-Aligned)
    const moveX = this.velocity.x * dt;
    const moveZ = this.velocity.z * dt;

    if (Math.abs(moveX) > 1e-6 || Math.abs(moveZ) > 1e-6) {
      this.position.x += moveX;
      this.position.z += moveZ;

      const obstacleBottom = this.position.y + stepHeight;
      const obstacleTop = this.position.y + height;

      for (let iter = 0; iter < 2; iter++) {
        for (const collider of nearbyColliders) {
          if (collider.type === "floor") continue;
          if (collider.max.y <= obstacleBottom) continue;
          if (collider.min.y >= obstacleTop) continue;

          const colResult = this.resolveObstacleCollision(
            collider,
            this.position.x,
            this.position.z,
            obstacleBottom,
            obstacleTop,
            radius
          );

          if (colResult && colResult.pen > 1e-4) {
            if (collider.body?.wake) collider.body.wake();
            this.position.x += colResult.nx * colResult.pen;
            this.position.z += colResult.nz * colResult.pen;

            const vDot = this.velocity.x * colResult.nx + this.velocity.z * colResult.nz;
            if (vDot < 0) {
              this.velocity.x -= vDot * colResult.nx;
              this.velocity.z -= vDot * colResult.nz;
            }
          }
        }
      }
    }

    // 2. Step-Up resolution onto low ledges & slope walking
    if (this.isGrounded || this.velocity.y <= 0) {
      const groundAtNewPos = this.findGroundBelow(
        this.position.x,
        this.position.z,
        this.position.y + stepHeight
      );

      if (
        groundAtNewPos.height > -Infinity &&
        groundAtNewPos.height <= this.position.y + stepHeight &&
        (groundAtNewPos.height > this.position.y || (this.isGrounded && groundAtNewPos.height >= this.position.y - 0.85))
      ) {
        // Verify headroom
        let hasHeadroom = true;
        for (const collider of nearbyColliders) {
          if (collider.type === "floor") continue;
          if (this.colliderOverlapsXZ(collider, this.position.x, this.position.z, groundRadius)) {
            const bottomY = this.getColliderBottomAt(
              collider,
              this.position.x,
              this.position.z,
              groundRadius
            );
            if (
              bottomY < groundAtNewPos.height + height &&
              bottomY > groundAtNewPos.height + 0.1
            ) {
              hasHeadroom = false;
              break;
            }
          }
        }

        if (hasHeadroom) {
          this.position.y = groundAtNewPos.height;
          this.isGrounded = true;
          if (this.velocity.y < 0) this.velocity.y = 0;
        }
      }
    }

    // 3. Vertical Movement & Collision (Ceiling & Floor)
    const dy = this.velocity.y * dt;
    if (dy > 0) {
      // Moving upwards (Jumping/rising) - check ceiling collision
      let maxAllowedY = this.position.y + dy;
      const headY = this.position.y + height;

      for (const collider of nearbyColliders) {
        if (collider.type === "floor") continue;
        const overlapsXZ = this.colliderOverlapsXZ(
          collider,
          this.position.x,
          this.position.z,
          groundRadius
        );

        if (overlapsXZ) {
          const bottomY = this.getColliderBottomAt(
            collider,
            this.position.x,
            this.position.z,
            groundRadius
          );
          if (headY <= bottomY + 0.1) {
            if (headY + dy > bottomY) {
              const ceilingMaxY = bottomY - height;
              if (ceilingMaxY < maxAllowedY) {
                maxAllowedY = ceilingMaxY;
                this.velocity.y = 0;
              }
            }
          }
        }
      }

      this.position.y = maxAllowedY;
      this.isGrounded = false;
    } else {
      // Moving downwards (Falling/grounded)
      const targetY = this.position.y + dy;
      let highestGround = -Infinity;

      for (const collider of nearbyColliders) {
        const overlapsXZ = this.colliderOverlapsXZ(
          collider,
          this.position.x,
          this.position.z,
          groundRadius
        );

        if (overlapsXZ) {
          const surfaceY = this.getColliderTopAt(
            collider,
            this.position.x,
            this.position.z,
            groundRadius
          );
          if (
            this.position.y >= surfaceY - 0.25 &&
            targetY <= surfaceY + 0.05
          ) {
            if (surfaceY > highestGround) {
              highestGround = surfaceY;
            }
          }
        }
      }

      if (highestGround > -Infinity) {
        this.position.y = highestGround;
        this.velocity.y = 0;
        this.isGrounded = true;
      } else {
        this.position.y = targetY;
        this.isGrounded = false;

        // Ground adhesion: snap to nearby ground if walking down a slight ledge/slope
        const groundBelow = this.findGroundBelow(
          this.position.x,
          this.position.z,
          this.position.y + 0.1
        );
        if (
          groundBelow.height > -Infinity &&
          this.position.y - groundBelow.height <= 0.45 &&
          this.position.y >= groundBelow.height
        ) {
          this.position.y = groundBelow.height;
          this.velocity.y = 0;
          this.isGrounded = true;
        }
      }
    }

    // 4. Anti-Penetration Guard (Only against obstacles taller than step height)
    const obstacleBottom = this.position.y + stepHeight;
    const obstacleTop = this.position.y + height - 0.05;

    for (const collider of nearbyColliders) {
      if (collider.type === "floor") continue;
      if (collider.max.y <= obstacleBottom) continue;
      if (collider.min.y >= obstacleTop) continue;

      const colResult = this.resolveObstacleCollision(
        collider,
        this.position.x,
        this.position.z,
        obstacleBottom,
        obstacleTop,
        radius
      );

      if (colResult && colResult.pen > 1e-4) {
        if (collider.body?.wake) collider.body.wake();
        this.position.x += colResult.nx * colResult.pen;
        this.position.z += colResult.nz * colResult.pen;

        const vDot = this.velocity.x * colResult.nx + this.velocity.z * colResult.nz;
        if (vDot < 0) {
          this.velocity.x -= vDot * colResult.nx;
          this.velocity.z -= vDot * colResult.nz;
        }
      }
    }
  }

  findGroundBelow(px, pz, maxY) {
    let highestGround = -Infinity;
    const radius = this.playerRadius * 0.75;

    const nearbyColliders = this.world.getNearbyColliders(
      new THREE.Vector3(px, 0, pz),
      radius + 2
    );

    for (const collider of nearbyColliders) {
      const overlapsXZ = this.colliderOverlapsXZ(collider, px, pz, radius);
      if (!overlapsXZ) continue;

      const surfaceY = this.getColliderTopAt(collider, px, pz, radius);
      if (surfaceY <= maxY + 0.1 && surfaceY > highestGround) {
        highestGround = surfaceY;
      }
    }

    return { height: highestGround };
  }

  updateAnimation(dt) {
    this.idleAnimTime += dt;

    const horizontalSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    const isMovingForward = this.isMoving && horizontalSpeed > 0.35;
    const targetWalkWeight = this.isGrounded && isMovingForward && !this.isClimbing ? 1 : 0;
    const targetJumpWeight = this.isGrounded || this.isClimbing ? 0 : 1;
    const targetClimbWeight = this.isClimbing ? 1 : 0;

    this.walkBlendWeight = this.fadeAnimationWeight(
      this.walkBlendWeight,
      targetWalkWeight,
      dt
    );
    this.jumpBlendWeight = this.fadeAnimationWeight(
      this.jumpBlendWeight,
      targetJumpWeight,
      dt
    );
    this.climbBlendWeight = this.fadeAnimationWeight(
      this.climbBlendWeight,
      targetClimbWeight,
      dt
    );

    // Keep walk cycle in sync with movement so it never hitches or stutters
    if (this.walkAnimData && (isMovingForward || this.walkBlendWeight > 0.01) && !this.isClimbing) {
      this.walkAnimTime += dt * Math.max(0.65, horizontalSpeed / this.walkSpeed);
    }

    let jumpPose = null;
    let fallPose = null;
    let transitionPose = null;
    let transitionProgress = null;
    let transitionWasActive = false;
    let climbPose = null;

    if (this.isClimbing) {
      this.airPhase = "climbing";
      this.landingPose = null;
      this.landingTimer = 0;

      // Update climb animation loop and speed scaling:
      // Play at regular speed when climbing at normal speed (climbSpeed ~8),
      // lower the playback speed when climbing at lower speeds,
      // and hold/pause current pose when stationary.
      const normalSpeed = this.climbSpeed || 8;
      const verticalSpeed = this.velocity.y;
      const absSpeedY = Math.abs(verticalSpeed);
      const latSpeed = Math.hypot(this.velocity.x, this.velocity.z);
      const totalSpeed = Math.max(absSpeedY, latSpeed);

      if (totalSpeed > 0.05) {
        const speedScale = Math.min(2.0, totalSpeed / normalSpeed);
        if (verticalSpeed > 0.05) {
          this.climbAnimTime += dt * speedScale;
        } else if (verticalSpeed < -0.05) {
          // Climbing downward plays the animation in reverse
          this.climbAnimTime -= dt * speedScale;
        } else {
          this.climbAnimTime += dt * speedScale;
        }
      }

      if (this.climbAnimData && this.climbAnimData.duration > 0) {
        const duration = this.climbAnimData.duration;
        this.climbAnimTime = ((this.climbAnimTime % duration) + duration) % duration;
      }

      climbPose = this.climbAnimData
        ? getAnimationPose(this.climbAnimData, this.climbAnimTime)
        : null;
    } else if (!this.isGrounded) {
      // In air - clear any landing snapshot
      this.landingPose = null;
      this.landingTimer = 0;

      const isRising = this.velocity.y > 0.1;
      if (this.airPhase === "grounded" || this.airPhase === "climbing") {
        this.airPhase = isRising ? "jump" : "fall";
        this.jumpAnimTime = 0;
        this.fallAnimTime = 0;
        this.transitionAnimTime = 0;
      } else if (
        !isRising &&
        this.airPhase === "jump" &&
        this.transitionAnimData
      ) {
        this.airPhase = "transition";
        this.transitionAnimTime = 0;
        this.fallAnimTime = 0;
      } else if (!isRising && this.airPhase === "jump") {
        this.airPhase = "fall";
        this.fallAnimTime = 0;
      }

      this.lastAirPhase = this.airPhase;

      if (this.airPhase === "jump") {
        this.jumpAnimTime += dt;
        jumpPose = this.jumpAnimData
          ? getAnimationPose(this.jumpAnimData, this.jumpAnimTime)
          : null;
        this.lastActiveAirPose = jumpPose;
      } else if (this.airPhase === "transition") {
        transitionWasActive = true;
        this.transitionAnimTime += dt * this.getTransitionPlaybackRate();
        this.fallAnimTime += dt;
        const duration = Math.max(this.transitionAnimData.duration, 0.001);
        transitionProgress = Math.min(1, this.transitionAnimTime / duration);
        transitionPose = getAnimationPose(
          this.transitionAnimData,
          this.transitionAnimTime
        );
        jumpPose = this.jumpAnimData
          ? getAnimationPose(this.jumpAnimData, this.jumpAnimTime)
          : null;
        fallPose = this.fallAnimData
          ? getAnimationPose(this.fallAnimData, this.fallAnimTime)
          : null;
        if (transitionProgress >= 1) this.airPhase = "fall";
        this.lastActiveAirPose = fallPose || transitionPose || jumpPose;
      } else {
        this.fallAnimTime += dt;
        fallPose = this.fallAnimData
          ? getAnimationPose(this.fallAnimData, this.fallAnimTime)
          : null;
        this.lastActiveAirPose = fallPose;
      }
    } else {
      // Grounded state
      this.airPhase = "grounded";
      this.jumpAnimTime = 0;
      this.fallAnimTime = 0;
      this.transitionAnimTime = 0;
    }

    // Base Idle layer
    const importedIdlePose = this.idleAnimData
      ? getAnimationPose(this.idleAnimData, this.idleAnimTime)
      : null;
    const animationLayers = [
      {
        pose: importedIdlePose,
        weight: 1,
        priority: this.idleAnimPriority
      }
    ];

    // Walk layer
    if (this.walkAnimData && this.walkBlendWeight > 0.001) {
      const walkPose = getAnimationPose(this.walkAnimData, this.walkAnimTime);
      if (walkPose) {
        animationLayers.push({
          pose: walkPose,
          weight: this.walkBlendWeight,
          priority: this.walkAnimPriority
        });
      }
    }

    // Airborne or landing crossfade layers
    if (!this.isGrounded && !this.isClimbing) {
      if (transitionWasActive && transitionProgress !== null) {
        const crossfadeProgress = this.smoothAnimationStep(transitionProgress);
        const transitionWeight = Math.sin(Math.PI * crossfadeProgress);
        animationLayers.push(
          {
            pose: jumpPose,
            weight: (1 - crossfadeProgress) * this.jumpBlendWeight,
            priority: this.jumpAnimPriority
          },
          {
            pose: transitionPose,
            weight: transitionWeight * this.jumpBlendWeight,
            priority: this.transitionAnimPriority
          },
          {
            pose: fallPose,
            weight: crossfadeProgress * this.jumpBlendWeight,
            priority: this.fallAnimPriority
          }
        );
      } else if (jumpPose && this.jumpBlendWeight > 0.001) {
        animationLayers.push({
          pose: jumpPose,
          weight: this.jumpBlendWeight,
          priority: this.jumpAnimPriority
        });
      } else if (fallPose && this.jumpBlendWeight > 0.001) {
        animationLayers.push({
          pose: fallPose,
          weight: this.jumpBlendWeight,
          priority: this.fallAnimPriority
        });
      }
    } else if (this.landingTimer > 0 && this.landingPose && !this.isClimbing) {
      // Smooth, glitch-free touchdown crossfade directly from the contact pose into walk / idle
      this.landingTimer -= dt;
      const t = Math.max(0, this.landingTimer / this.landingFadeDuration);
      const landingWeight = this.smoothAnimationStep(t);
      if (landingWeight > 0.001) {
        animationLayers.push({
          pose: this.landingPose,
          weight: landingWeight,
          priority: AnimationPriority.Action
        });
      } else {
        this.landingPose = null;
      }
    }

    // Climb layer (Action priority overrides Idle/Walk while climbing, fades smoothly)
    if (climbPose && this.climbBlendWeight > 0.001) {
      animationLayers.push({
        pose: climbPose,
        weight: this.climbBlendWeight,
        priority: this.climbAnimPriority
      });
    }

    const currentPose = composeAnimationLayers(animationLayers);
    if (currentPose) this.rig.applyPose(currentPose);
  }

  fadeAnimationWeight(currentWeight, targetWeight, dt) {
    // Exponential easing gives the same quick-but-natural response on every
    // frame, without the visible step that a direct weight swap creates.
    const fadeTime = Math.max(this.animationFadeDuration, 0.001);
    const alpha = 1 - Math.exp(-dt / fadeTime);
    const nextWeight = currentWeight + (targetWeight - currentWeight) * alpha;
    return Math.abs(nextWeight - targetWeight) < 0.001 ? targetWeight : nextWeight;
  }

  smoothAnimationStep(value) {
    const t = Math.max(0, Math.min(1, value));
    return t * t * (3 - 2 * t);
  }

  getTransitionPlaybackRate() {
    if (!this.transitionAnimData || this.transitionAnimData.duration <= 0) return 1;

    // Fit the authored transition into the expected falling half of a jump.
    const fallWindow = this.jumpForce / Math.abs(this.gravity);
    return this.transitionAnimData.duration / Math.max(fallWindow, 0.001);
  }

  respawn(spawnPosition = null) {
    this.rig.stopRagdoll();
    this.setHealth(this.maxHealth);
    this.isDead = false;
    this.deathTimer = 0;
    if (spawnPosition?.isVector3) {
      this.position.copy(spawnPosition);
    } else {
      this.position.set(0, 0, 0);
    }
    this.velocity.set(0, 0, 0);
    this.isGrounded = true;
    this.isMoving = false;
    this.yaw = 0;
    this.targetYaw = 0;
    this.jumpRequested = false;
    this.jumpAnimTime = 0;
    this.fallAnimTime = 0;
    this.transitionAnimTime = 0;
    this.climbAnimTime = 0;
    this.walkBlendWeight = 0;
    this.jumpBlendWeight = 0;
    this.climbBlendWeight = 0;
    this.lastActiveAirPose = null;
    this.landingPose = null;
    this.landingTimer = 0;
    this.airPhase = "grounded";
    this.lastAirPhase = "fall";
    this.isClimbing = false;
    this.activeLadder = null;
    this.ladderRegrabCooldown = 0;
    this.ladderInputDirection = 1;
    this.fallSoundTimer = 0;
  }
}
