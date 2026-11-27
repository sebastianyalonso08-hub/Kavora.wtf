import * as CANNON from "https://esm.sh/cannon-es@0.20.0";
import RAPIER from "https://esm.sh/@dimforge/rapier3d-compat@0.19.3";
import * as THREE from "https://esm.sh/three@0.160.0";

const GRAVITY = -140;
const FIXED_STEP = 1 / 120;
const MAX_SUBSTEPS = 8;

let rapierReady = null;

async function loadRapier() {
  if (!rapierReady) {
    const initialization = RAPIER.init()
      .then(() => RAPIER)
      .catch((error) => {
        console.warn("Rapier could not initialize; using Cannon for all parts.", error);
        return null;
      });
    let timeoutId;
    const timeout = new Promise((resolve) => {
      timeoutId = globalThis.setTimeout(() => {
        console.warn("Rapier initialization timed out; using Cannon for startup.");
        resolve(null);
      }, 4000);
    });
    rapierReady = Promise.race([initialization, timeout]).finally(() => {
      globalThis.clearTimeout(timeoutId);
    });
  }
  return rapierReady;
}

function quaternionFromRotation(rotation, target = new THREE.Quaternion()) {
  if (!Array.isArray(rotation) || rotation.length < 9) {
    if (typeof target.identity === "function") return target.identity();
    return target.set(0, 0, 0, 1);
  }
  const matrix = new THREE.Matrix4().set(
    rotation[0], rotation[1], rotation[2], 0,
    rotation[3], rotation[4], rotation[5], 0,
    rotation[6], rotation[7], rotation[8], 0,
    0, 0, 0, 1
  );
  const quaternion = new THREE.Quaternion().setFromRotationMatrix(matrix);
  if (target instanceof THREE.Quaternion) return target.copy(quaternion);
  if (typeof target.set === "function") {
    target.set(quaternion.x, quaternion.y, quaternion.z, quaternion.w);
  }
  return target;
}

function copyRapierQuaternion(rotation, target) {
  target.set(rotation.x, rotation.y, rotation.z, rotation.w);
}

function copyCannonQuaternion(rotation, target) {
  target.set(rotation.x, rotation.y, rotation.z, rotation.w);
}

function makeCannonMaterial() {
  return new CANNON.Material("world-dynamic");
}

function addCannonStaticCollider(world, collider, material) {
  const size = collider.partSize || [
    collider.size.x,
    collider.size.y,
    collider.size.z
  ];
  const body = new CANNON.Body({
    mass: 0,
    material,
    type: CANNON.Body.STATIC
  });
  body.position.set(
    collider.partPosition?.[0] ?? collider.center.x,
    collider.partPosition?.[1] ?? collider.center.y,
    collider.partPosition?.[2] ?? collider.center.z
  );
  quaternionFromRotation(collider.rotation, body.quaternion);
  body.addShape(new CANNON.Box(new CANNON.Vec3(
    Math.max(0.025, size[0] * 0.5),
    Math.max(0.025, size[1] * 0.5),
    Math.max(0.025, size[2] * 0.5)
  )));
  world.addBody(body);
  return body;
}

function addRapierStaticCollider(RAPIER, world, collider) {
  const size = collider.partSize || [
    collider.size.x,
    collider.size.y,
    collider.size.z
  ];
  const position = {
    x: collider.partPosition?.[0] ?? collider.center.x,
    y: collider.partPosition?.[1] ?? collider.center.y,
    z: collider.partPosition?.[2] ?? collider.center.z
  };
  const quaternion = quaternionFromRotation(collider.rotation);
  const rigidBody = world.createRigidBody(
    RAPIER.RigidBodyDesc.fixed()
      .setTranslation(position.x, position.y, position.z)
      .setRotation({
        x: quaternion.x,
        y: quaternion.y,
        z: quaternion.z,
        w: quaternion.w
      })
  );
  const colliderHandle = world.createCollider(
    RAPIER.ColliderDesc.cuboid(
      Math.max(0.025, size[0] * 0.5),
      Math.max(0.025, size[1] * 0.5),
      Math.max(0.025, size[2] * 0.5)
    )
      .setFriction(0.82)
      .setRestitution(0.08),
    rigidBody
  );
  return { rigidBody, collider: colliderHandle };
}

function createCannonShape(body) {
  const hx = Math.max(0.025, body.size.x * 0.5);
  const hy = Math.max(0.025, body.size.y * 0.5);
  const hz = Math.max(0.025, body.size.z * 0.5);

  if (body.shape === 0) {
    return {
      shape: new CANNON.Sphere(Math.max(0.025, Math.min(hx, hy, hz))),
      orientation: new CANNON.Quaternion()
    };
  }

  if (body.shape === 2) {
    // Roblox cylinders use local X as their long axis; Cannon uses Y.
    return {
      shape: new CANNON.Cylinder(
        Math.max(0.025, Math.max(hy, hz)),
        Math.max(0.025, Math.max(hy, hz)),
        Math.max(0.05, body.size.x),
        16
      ),
      orientation: new CANNON.Quaternion().setFromEuler(0, 0, Math.PI * 0.5)
    };
  }

  return {
    shape: new CANNON.Box(new CANNON.Vec3(hx, hy, hz)),
    orientation: new CANNON.Quaternion()
  };
}

function createRapierShape(RAPIER, body) {
  const hx = Math.max(0.025, body.size.x * 0.5);
  const hy = Math.max(0.025, body.size.y * 0.5);
  const hz = Math.max(0.025, body.size.z * 0.5);

  if (body.shape === 0) {
    return {
      collider: RAPIER.ColliderDesc.ball(Math.max(0.025, Math.min(hx, hy, hz))),
      rotation: null
    };
  }

  if (body.shape === 2) {
    return {
      collider: RAPIER.ColliderDesc.cylinder(
        Math.max(0.025, Math.max(hy, hz)),
        Math.max(0.025, Math.max(hy, hz))
      ),
      rotation: new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(0, 0, 1),
        Math.PI * 0.5
      )
    };
  }

  return {
    collider: RAPIER.ColliderDesc.cuboid(hx, hy, hz),
    rotation: null
  };
}

function overlapNormal(a, b, target = new THREE.Vector3()) {
  target.subVectors(a.position, b.position);
  const distance = target.length();
  if (distance > 1e-5) return target.multiplyScalar(1 / distance);
  target.set(0, 1, 0);
  return target;
}

/**
 * Hybrid backend for unanchored parts.
 *
 * Rapier handles the ordinary Roblox blocks. Cannon handles round and
 * cylindrical parts because its shape implementation is especially forgiving
 * for those at low frame rates. A small cross-engine bridge keeps the two
 * lanes from passing through one another. The existing player controller stays
 * kinematic and is bridged into this backend by World.
 */
export async function createHybridPhysicsBackend(colliders, bodies) {
  const rapier = await loadRapier();
  try {
    return new HybridPhysicsBackend(rapier, colliders, bodies);
  } catch (error) {
    console.warn(
      "Hybrid physics setup failed; retrying with Cannon.",
      error?.message || error
    );
    try {
      return new HybridPhysicsBackend(null, colliders, bodies);
    } catch (fallbackError) {
      console.error(
        "Cannon fallback setup failed; using the built-in solver.",
        fallbackError?.message || fallbackError
      );
      return null;
    }
  }
}

class HybridPhysicsBackend {
  constructor(RAPIER, colliders, bodies) {
    this.RAPIER = RAPIER;
    this.cannon = {
      world: new CANNON.World({
        gravity: new CANNON.Vec3(0, GRAVITY, 0),
        allowSleep: true
      }),
      material: makeCannonMaterial(),
      handles: new Map(),
      staticHandles: new Map()
    };
    this.cannon.world.broadphase = new CANNON.SAPBroadphase(this.cannon.world);
    this.cannon.world.solver.iterations = 12;
    this.cannon.world.solver.tolerance = 0.001;
    this.cannon.world.defaultContactMaterial.friction = 0.82;
    this.cannon.world.defaultContactMaterial.restitution = 0.08;

    this.rapier = RAPIER
      ? {
          world: new RAPIER.World({ x: 0, y: GRAVITY, z: 0 }),
          handles: new Map(),
          staticHandles: new Map()
        }
      : null;

    this.usesCannon = !this.rapier || bodies.some((body) => body.shape !== 1);
    this.addStaticColliders(colliders);
    bodies.forEach((body) => this.addBody(body));
  }

  addStaticColliders(colliders) {
    for (const collider of colliders) {
      if (collider.body || (collider.type !== "solid" && collider.type !== "floor")) {
        continue;
      }
      if (this.usesCannon) {
        this.cannon.staticHandles.set(
          collider,
          addCannonStaticCollider(this.cannon.world, collider, this.cannon.material)
        );
      }
      if (this.rapier) {
        this.rapier.staticHandles.set(
          collider,
          addRapierStaticCollider(this.RAPIER, this.rapier.world, collider)
        );
      }
    }
  }

  updateStaticCollider(collider) {
    if (!collider) return;

    const position = collider.partPosition || [
      collider.center.x,
      collider.center.y,
      collider.center.z
    ];
    const rotation = quaternionFromRotation(collider.rotation);

    const cannonBody = this.cannon.staticHandles.get(collider);
    if (cannonBody) {
      cannonBody.position.set(position[0], position[1], position[2]);
      cannonBody.quaternion.set(rotation.x, rotation.y, rotation.z, rotation.w);
      cannonBody.updateAABB();
      cannonBody.aabbNeedsUpdate = true;
      this.cannon.world.broadphase.dirty = true;
    }

    const rapierHandle = this.rapier?.staticHandles.get(collider);
    if (rapierHandle) {
      rapierHandle.rigidBody.setTranslation({
        x: position[0],
        y: position[1],
        z: position[2]
      }, true);
      rapierHandle.rigidBody.setRotation({
        x: rotation.x,
        y: rotation.y,
        z: rotation.z,
        w: rotation.w
      }, true);
    }
  }

  addBody(body) {
    const useRapier = Boolean(this.rapier && body.shape === 1);
    if (useRapier) {
      const descriptor = this.RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(body.position.x, body.position.y, body.position.z)
        .setRotation({
          x: body.quaternion.x,
          y: body.quaternion.y,
          z: body.quaternion.z,
          w: body.quaternion.w
        })
        .setLinvel(body.velocity.x, body.velocity.y, body.velocity.z)
        .setAngvel({
          x: body.angularVelocity.x,
          y: body.angularVelocity.y,
          z: body.angularVelocity.z
        })
        .setLinearDamping(0.025)
        .setAngularDamping(0.08)
        .setCanSleep(true);
      const rigidBody = this.rapier.world.createRigidBody(descriptor);
      if (body.canCollide) {
        const shape = createRapierShape(this.RAPIER, body);
        const collider = shape.collider
          .setDensity(0.75)
          .setFriction(0.82)
          .setRestitution(0.12);
        if (shape.rotation) {
          collider.setRotation({
            x: shape.rotation.x,
            y: shape.rotation.y,
            z: shape.rotation.z,
            w: shape.rotation.w
          });
        }
        this.rapier.world.createCollider(collider, rigidBody);
      }
      this.rapier.handles.set(body, { rigidBody });
      body.backend = this;
      return;
    }

    const cannonBody = new CANNON.Body({
      mass: body.canCollide ? body.mass : Math.max(0.01, body.mass),
      material: this.cannon.material,
      allowSleep: true,
      sleepSpeedLimit: 0.15,
      sleepTimeLimit: 0.2,
      linearDamping: 0.025,
      angularDamping: 0.08,
      position: new CANNON.Vec3(body.position.x, body.position.y, body.position.z),
      quaternion: new CANNON.Quaternion(
        body.quaternion.x,
        body.quaternion.y,
        body.quaternion.z,
        body.quaternion.w
      )
    });
    cannonBody.velocity.set(body.velocity.x, body.velocity.y, body.velocity.z);
    cannonBody.angularVelocity.set(
      body.angularVelocity.x,
      body.angularVelocity.y,
      body.angularVelocity.z
    );
    if (body.canCollide) {
      const shape = createCannonShape(body);
      cannonBody.addShape(shape.shape, new CANNON.Vec3(), shape.orientation);
    }
    this.cannon.world.addBody(cannonBody);
    this.cannon.handles.set(body, { cannonBody });
    body.backend = this;
  }

  wake(body) {
    const rapierHandle = this.rapier?.handles.get(body);
    if (rapierHandle) {
      rapierHandle.rigidBody.wakeUp();
      return;
    }
    const cannonHandle = this.cannon.handles.get(body);
    cannonHandle?.cannonBody.wakeUp();
  }

  applyVelocity(body) {
    const rapierHandle = this.rapier?.handles.get(body);
    if (rapierHandle) {
      rapierHandle.rigidBody.setLinvel({
        x: body.velocity.x,
        y: body.velocity.y,
        z: body.velocity.z
      }, true);
      rapierHandle.rigidBody.setAngvel({
        x: body.angularVelocity.x,
        y: body.angularVelocity.y,
        z: body.angularVelocity.z
      }, true);
      return;
    }
    const cannonHandle = this.cannon.handles.get(body);
    if (cannonHandle) {
      const cannonBody = cannonHandle.cannonBody;
      cannonBody.velocity.set(body.velocity.x, body.velocity.y, body.velocity.z);
      cannonBody.angularVelocity.set(
        body.angularVelocity.x,
        body.angularVelocity.y,
        body.angularVelocity.z
      );
      cannonBody.wakeUp();
    }
  }

  applyPosition(body) {
    const rapierHandle = this.rapier?.handles.get(body);
    if (rapierHandle) {
      rapierHandle.rigidBody.setTranslation({
        x: body.position.x,
        y: body.position.y,
        z: body.position.z
      }, true);
      return;
    }
    const cannonHandle = this.cannon.handles.get(body);
    if (cannonHandle) {
      cannonHandle.cannonBody.position.set(
        body.position.x,
        body.position.y,
        body.position.z
      );
      cannonHandle.cannonBody.wakeUp();
    }
  }

  applyRotation(body) {
    const rapierHandle = this.rapier?.handles.get(body);
    if (rapierHandle) {
      rapierHandle.rigidBody.setRotation({
        x: body.quaternion.x,
        y: body.quaternion.y,
        z: body.quaternion.z,
        w: body.quaternion.w
      }, true);
      return;
    }
    const cannonHandle = this.cannon.handles.get(body);
    if (cannonHandle) {
      cannonHandle.cannonBody.quaternion.set(
        body.quaternion.x,
        body.quaternion.y,
        body.quaternion.z,
        body.quaternion.w
      );
      cannonHandle.cannonBody.wakeUp();
    }
  }

  step(delta) {
    const dt = Math.min(Math.max(Number(delta) || 0, 0), 0.05);
    if (dt <= 0) return;
    const substeps = Math.min(MAX_SUBSTEPS, Math.max(1, Math.ceil(dt / FIXED_STEP)));
    const subDt = dt / substeps;

    for (const body of this.cannon.handles.keys()) this.applyVelocity(body);
    if (this.rapier) {
      for (const body of this.rapier.handles.keys()) this.applyVelocity(body);
    }

    for (let step = 0; step < substeps; step++) {
      this.cannon.world.step(subDt);
      if (this.rapier) {
        this.rapier.world.timestep = subDt;
        this.rapier.world.step();
      }
      this.bridgeEngines();
    }

    for (const body of this.cannon.handles.keys()) this.syncCannonBody(body);
    if (this.rapier) {
      for (const body of this.rapier.handles.keys()) this.syncRapierBody(body);
    }
  }

  syncCannonBody(body) {
    const cannonBody = this.cannon.handles.get(body)?.cannonBody;
    if (!cannonBody) return;
    body.position.set(cannonBody.position.x, cannonBody.position.y, cannonBody.position.z);
    copyCannonQuaternion(cannonBody.quaternion, body.quaternion);
    body.velocity.set(cannonBody.velocity.x, cannonBody.velocity.y, cannonBody.velocity.z);
    body.angularVelocity.set(
      cannonBody.angularVelocity.x,
      cannonBody.angularVelocity.y,
      cannonBody.angularVelocity.z
    );
    body.isSleeping = cannonBody.sleepState === CANNON.Body.SLEEPING;
    body.isGrounded = body.position.y - body.boundingRadius <= 0.15;
    body.updateRotationMatrix();
  }

  syncRapierBody(body) {
    const rigidBody = this.rapier.handles.get(body)?.rigidBody;
    if (!rigidBody) return;
    const position = rigidBody.translation();
    const rotation = rigidBody.rotation();
    const velocity = rigidBody.linvel();
    const angularVelocity = rigidBody.angvel();
    body.position.set(position.x, position.y, position.z);
    copyRapierQuaternion(rotation, body.quaternion);
    body.velocity.set(velocity.x, velocity.y, velocity.z);
    body.angularVelocity.set(angularVelocity.x, angularVelocity.y, angularVelocity.z);
    body.isSleeping = rigidBody.isSleeping();
    body.isGrounded = body.position.y - body.boundingRadius <= 0.15;
    body.updateRotationMatrix();
  }

  bridgeEngines() {
    if (!this.rapier || this.cannon.handles.size === 0 || this.rapier.handles.size === 0) {
      return;
    }

    const cannonBodies = [...this.cannon.handles.entries()];
    const rapierBodies = [...this.rapier.handles.entries()];
    const normal = new THREE.Vector3();

    for (const [cannonBodyRecord, cannonHandle] of cannonBodies) {
      const cannonBody = cannonHandle.cannonBody;
      if (!cannonBody.shapes.length) continue;
      const cannonPosition = new THREE.Vector3(
        cannonBody.position.x,
        cannonBody.position.y,
        cannonBody.position.z
      );

      for (const [rapierBodyRecord, rapierHandle] of rapierBodies) {
        if (!rapierBodyRecord.canCollide) continue;
        const rapierPosition = rapierHandle.rigidBody.translation();
        const rapierPositionVector = new THREE.Vector3(
          rapierPosition.x,
          rapierPosition.y,
          rapierPosition.z
        );
        const minimumDistance =
          cannonBodyRecord.boundingRadius + rapierBodyRecord.boundingRadius;
        const distance = cannonPosition.distanceTo(rapierPositionVector);
        if (distance >= minimumDistance) continue;

        normal.subVectors(cannonPosition, rapierPositionVector);
        if (normal.lengthSq() < 1e-8) normal.set(0, 1, 0);
        else normal.normalize();
        const penetration = minimumDistance - distance;
        cannonBody.position.x += normal.x * penetration * 0.5;
        cannonBody.position.y += normal.y * penetration * 0.5;
        cannonBody.position.z += normal.z * penetration * 0.5;
        rapierHandle.rigidBody.setTranslation({
          x: rapierPosition.x - normal.x * penetration * 0.5,
          y: rapierPosition.y - normal.y * penetration * 0.5,
          z: rapierPosition.z - normal.z * penetration * 0.5
        }, true);

        const rapierVelocity = rapierHandle.rigidBody.linvel();
        const cannonVelocity = new THREE.Vector3(
          cannonBody.velocity.x,
          cannonBody.velocity.y,
          cannonBody.velocity.z
        );
        const otherVelocity = new THREE.Vector3(
          rapierVelocity.x,
          rapierVelocity.y,
          rapierVelocity.z
        );
        const relativeNormalVelocity = cannonVelocity
          .sub(otherVelocity)
          .dot(normal);
        if (relativeNormalVelocity >= 0) continue;

        const impulse = -relativeNormalVelocity * 0.75;
        cannonBody.velocity.x += normal.x * impulse;
        cannonBody.velocity.y += normal.y * impulse;
        cannonBody.velocity.z += normal.z * impulse;
        rapierHandle.rigidBody.setLinvel({
          x: rapierVelocity.x - normal.x * impulse,
          y: rapierVelocity.y - normal.y * impulse,
          z: rapierVelocity.z - normal.z * impulse
        }, true);
        cannonBody.wakeUp();
        rapierHandle.rigidBody.wakeUp();
      }
    }
  }
}
