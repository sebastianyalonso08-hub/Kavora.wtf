/**
 * Roblox .rbxmx KeyframeSequence Parser & Interpolator
 */

// Roblox Easing functions
export function getEasingValue(t, style, direction) {
  // t: 0..1
  // style: 0=Linear, 1=Constant, 2=Elastic, 3=Cubic, 4=Bounce, 5=Quad, 6=Quart, 7=Quint, 8=Sine, 9=Exponential, 10=Circular, 11=Back
  // direction: 0=In, 1=Out, 2=InOut
  if (t <= 0) return 0;
  if (t >= 1) return 1;

  function baseEase(k, st) {
    switch (st) {
      case 0: // Linear
        return k;
      case 1: // Constant
        return 0;
      case 2: { // Elastic
        if (k === 0) return 0;
        if (k === 1) return 1;
        return -Math.pow(2, 10 * (k - 1)) * Math.sin((k - 1.1) * 5 * Math.PI);
      }
      case 3: // Cubic
        return k * k * k;
      case 4: { // Bounce
        let k1 = 1 - k;
        if (k1 < 1 / 2.75) {
          return 1 - (7.5625 * k1 * k1);
        } else if (k1 < 2 / 2.75) {
          k1 -= 1.5 / 2.75;
          return 1 - (7.5625 * k1 * k1 + 0.75);
        } else if (k1 < 2.5 / 2.75) {
          k1 -= 2.25 / 2.75;
          return 1 - (7.5625 * k1 * k1 + 0.9375);
        } else {
          k1 -= 2.625 / 2.75;
          return 1 - (7.5625 * k1 * k1 + 0.984375);
        }
      }
      case 5: // Quad
        return k * k;
      case 6: // Quart
        return k * k * k * k;
      case 7: // Quint
        return k * k * k * k * k;
      case 8: // Sine
        return 1 - Math.cos((k * Math.PI) / 2);
      case 9: // Exponential
        return Math.pow(2, 10 * (k - 1));
      case 10: // Circular
        return 1 - Math.sqrt(1 - k * k);
      case 11: { // Back
        const s = 1.70158;
        return k * k * ((s + 1) * k - s);
      }
      default:
        return k;
    }
  }

  // Direction: 0 = In, 1 = Out, 2 = InOut
  if (direction === 1) { // Out
    return 1 - baseEase(1 - t, style);
  } else if (direction === 2) { // InOut
    if (t < 0.5) {
      return 0.5 * baseEase(t * 2, style);
    } else {
      return 0.5 * (2 - baseEase(2 - t * 2, style));
    }
  } else { // In (0)
    return baseEase(t, style);
  }
}

/**
 * Converts a 3x3 rotation matrix to a quaternion [x, y, z, w]
 */
export function matrixToQuaternion(r00, r01, r02, r10, r11, r12, r20, r21, r22) {
  // In Roblox:
  // Column 0 = (r00, r10, r20)
  // Column 1 = (r01, r11, r21)
  // Column 2 = (r02, r12, r22)
  const trace = r00 + r11 + r22;
  let qx, qy, qz, qw;

  if (trace > 0) {
    const s = 0.5 / Math.sqrt(trace + 1.0);
    qw = 0.25 / s;
    qx = (r21 - r12) * s;
    qy = (r02 - r20) * s;
    qz = (r10 - r01) * s;
  } else {
    if (r00 > r11 && r00 > r22) {
      const s = 2.0 * Math.sqrt(1.0 + r00 - r11 - r22);
      qw = (r21 - r12) / s;
      qx = 0.25 * s;
      qy = (r01 + r10) / s;
      qz = (r02 + r20) / s;
    } else if (r11 > r22) {
      const s = 2.0 * Math.sqrt(1.0 + r11 - r00 - r22);
      qw = (r02 - r20) / s;
      qx = (r01 + r10) / s;
      qy = 0.25 * s;
      qz = (r12 + r21) / s;
    } else {
      const s = 2.0 * Math.sqrt(1.0 + r22 - r00 - r11);
      qw = (r10 - r01) / s;
      qx = (r02 + r20) / s;
      qy = (r12 + r21) / s;
      qz = 0.25 * s;
    }
  }

  // Normalize
  const len = Math.sqrt(qx * qx + qy * qy + qz * qz + qw * qw) || 1;
  return [qx / len, qy / len, qz / len, qw / len];
}

/**
 * Parses Roblox .rbxmx XML string into structured animation data
 */
export function parseRbxmxAnimation(xmlString) {
  const hipHeightMatch = xmlString.match(/<float name="AuthoredHipHeight">([^<]+)<\/float>/i);
  const loopMatch = xmlString.match(/<bool name="Loop">([^<]+)<\/bool>/i);
  const priorityMatch = xmlString.match(/<token name="Priority">(\d+)<\/token>/i);
  const nameMatch = xmlString.match(/<Item class="KeyframeSequence"[^>]*>[\s\S]*?<string name="Name">([^<]*)<\/string>/i);

  const authoredHipHeight = hipHeightMatch ? parseFloat(hipHeightMatch[1]) : 2;
  const loop = loopMatch ? loopMatch[1].toLowerCase() === "true" : true;
  const priority = priorityMatch ? parseInt(priorityMatch[1], 10) : 1000;
  const animName = nameMatch ? nameMatch[1] : "Animation";

  // Parse Keyframes using regex matching
  const keyframeBlocks = xmlString.split(/<Item class="Keyframe"[^>]*>/i).slice(1);
  const rawKeyframes = [];

  for (const block of keyframeBlocks) {
    const timeMatch = block.match(/<float name="Time">([^<]+)<\/float>/i);
    if (!timeMatch) continue;
    const time = parseFloat(timeMatch[1]);
    const kfNameMatch = block.match(/<string name="Name">([^<]*)<\/string>/i);
    const kfName = kfNameMatch ? kfNameMatch[1] : "";

    const poses = {};
    const poseBlocks = block.split(/<Item class="Pose"[^>]*>/i).slice(1);

    for (const pBlock of poseBlocks) {
      const pNameMatch = pBlock.match(/<string name="Name">([^<]+)<\/string>/i);
      const cfMatch = pBlock.match(
        /<CoordinateFrame name="CFrame">\s*<X>([^<]+)<\/X>\s*<Y>([^<]+)<\/Y>\s*<Z>([^<]+)<\/Z>\s*<R00>([^<]+)<\/R00>\s*<R01>([^<]+)<\/R01>\s*<R02>([^<]+)<\/R02>\s*<R10>([^<]+)<\/R10>\s*<R11>([^<]+)<\/R11>\s*<R12>([^<]+)<\/R12>\s*<R20>([^<]+)<\/R20>\s*<R21>([^<]+)<\/R21>\s*<R22>([^<]+)<\/R22>/i
      );
      const easingDir = parseInt((pBlock.match(/<token name="EasingDirection">(\d+)<\/token>/i) || [0, 0])[1]);
      const easingStyle = parseInt((pBlock.match(/<token name="EasingStyle">(\d+)<\/token>/i) || [0, 0])[1]);
      const weight = parseFloat((pBlock.match(/<float name="Weight">([\d\.\-eE]+)<\/float>/i) || [1, 1])[1]);

      if (pNameMatch && cfMatch) {
        const x = parseFloat(cfMatch[1]);
        const y = parseFloat(cfMatch[2]);
        const z = parseFloat(cfMatch[3]);
        const r00 = parseFloat(cfMatch[4]);
        const r01 = parseFloat(cfMatch[5]);
        const r02 = parseFloat(cfMatch[6]);
        const r10 = parseFloat(cfMatch[7]);
        const r11 = parseFloat(cfMatch[8]);
        const r12 = parseFloat(cfMatch[9]);
        const r20 = parseFloat(cfMatch[10]);
        const r21 = parseFloat(cfMatch[11]);
        const r22 = parseFloat(cfMatch[12]);

        const quat = matrixToQuaternion(r00, r01, r02, r10, r11, r12, r20, r21, r22);

        poses[pNameMatch[1]] = {
          position: [x, y, z],
          rotationMatrix: [r00, r01, r02, r10, r11, r12, r20, r21, r22],
          quaternion: quat,
          easingDir,
          easingStyle,
          weight
        };
      }
    }

    rawKeyframes.push({
      time,
      name: kfName,
      poses
    });
  }

  rawKeyframes.sort((a, b) => a.time - b.time);

  // If first keyframe is not at 0, clone the first to 0
  if (rawKeyframes.length > 0 && rawKeyframes[0].time > 0) {
    rawKeyframes.unshift({
      ...rawKeyframes[0],
      time: 0
    });
  }

  const duration = rawKeyframes.length > 0 ? rawKeyframes[rawKeyframes.length - 1].time : 0;

  // Collect all animated part names
  const animatedParts = new Set();
  rawKeyframes.forEach((kf) => {
    Object.keys(kf.poses).forEach((part) => animatedParts.add(part));
  });

  return {
    name: animName,
    authoredHipHeight,
    loop,
    priority,
    duration: duration > 0 ? duration : 1,
    keyframes: rawKeyframes,
    animatedParts: Array.from(animatedParts)
  };
}
