// Attachment transforms authored in each accessory's Handle.  The tiny
// non-zero values are preserved from the source XML, but are visually
// equivalent to zero; the placement code only needs the local position.
const ACCESSORY_ATTACHMENT_DATA = {
  "eye-poppers": {
    name: "FaceFrontAttachment",
    position: [3.93629307e-9, -0.300000191, -0.40027231],
    targetOffset: [0, 0.18, 0]
  },
  "blue-paintball-mask": {
    name: "HatAttachment",
    position: [8.65838956e-9, 0.5, -0.000272244215],
    targetOffset: [0, 0, -0.12]
  },
  "red-paintball-mask": {
    name: "HatAttachment",
    position: [8.65838956e-9, 0.5, -0.000272244215],
    targetOffset: [0, 0, -0.12]
  },
  "bandit": {
    name: "FaceFrontAttachment",
    position: [3.93629307e-9, 0.300000191, -0.600272298],
    targetOffset: [0, -0.075, 0.025]
  },
  "surgeons-mask": {
    name: "FaceFrontAttachment",
    position: [3.93538357e-9, 0.230000019, -0.580272317],
    targetOffset: [0, -0.075, 0.025]
  },
  "mouse-nose": {
    name: "FaceFrontAttachment",
    position: [3.93538357e-9, 0.0999999046, 0.199727714]
  },
  "master-of-disguise-mustache": {
    name: "FaceFrontAttachment",
    position: [0, 0.0199999996, -0.0299999993]
  },
  "funny-disguise": {
    name: "FaceFrontAttachment",
    position: [3.93538357e-9, -0.28000021, -0.300272286],
    targetOffset: [0, 0.13, 0]
  }
};

// Standard R6 Head attachment positions, expressed in Head local space.
// The accessory group is parented to Head, so these are the target points
// used by the equivalent AccessoryWeld.
const HEAD_ATTACHMENT_POSITIONS = {
  FaceFrontAttachment: [0, 0, -0.6],
  HatAttachment: [0, 0.5, 0],
  HairAttachment: [0, 0.5, 0]
};

export const HAT_HAIR_VERTICAL_OFFSET = -0.1;
export const FACE_FRONT_DEPTH_OFFSET = 0.1;

export function getAccessoryAttachmentData(itemOrId) {
  const item = itemOrId && typeof itemOrId === "object" ? itemOrId : null;
  const id = item?.id || (typeof itemOrId === "string" ? itemOrId : "");
  const authored = ACCESSORY_ATTACHMENT_DATA[id];

  return {
    name: authored?.name || item?.attachmentMount || "HairAttachment",
    position: authored?.position || item?.attachmentPosition || [0, 0, 0],
    targetOffset: authored?.targetOffset || item?.attachmentTargetOffset || [0, 0, 0]
  };
}

export function getHeadAttachmentPosition(attachmentName) {
  const position = [
    ...(HEAD_ATTACHMENT_POSITIONS[attachmentName] || [0, 0, 0])
  ];
  if (attachmentName === "FaceFrontAttachment") {
    position[2] += FACE_FRONT_DEPTH_OFFSET;
  }
  if (attachmentName === "HatAttachment" || attachmentName === "HairAttachment") {
    position[1] += HAT_HAIR_VERTICAL_OFFSET;
  }
  return position;
}
