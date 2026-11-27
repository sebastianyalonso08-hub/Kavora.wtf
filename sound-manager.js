/**
 * Low-latency Web Audio sound manager.
 *
 * The gameplay sounds are fetched and decoded up front. Each one-shot uses a
 * fresh buffer source, while footsteps and falling use persistent loops.
 */
export class SoundManager {
  constructor() {
    this.enabled = true;
    this.buffers = new Map();
    this.footstepSource = null;
    this.footstepGain = null;
    this.footstepPitchScale = 1;
    this.fallingSource = null;
    this.fallingGain = null;
    this.eventController = new AbortController();
    this.soundPaths = {
      footsteps: "uploads/action_footsteps_plastic.mp3",
      jump: "uploads/action_jump__1_.mp3",
      landing: "uploads/action_jump_land.mp3",
      falling: "uploads/action_falling.mp3",
      death: "uploads/uuhhh.mp3"
    };

    this.audioContext = this.createAudioContext();
    this.ready = this.loadBuffers();
    this.bindUnlockGesture();
  }

  createAudioContext() {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return null;

    try {
      return new AudioContextClass({ latencyHint: "interactive" });
    } catch (error) {
      console.warn("Web Audio is unavailable:", error);
      return null;
    }
  }

  bindUnlockGesture() {
    const unlock = () => {
      if (this.audioContext?.state === "suspended") {
        void this.audioContext.resume().catch(() => {});
      }
    };

    const signal = this.eventController.signal;
    window.addEventListener("keydown", unlock, { signal });
    window.addEventListener("pointerdown", unlock, { signal });
    window.addEventListener("touchstart", unlock, { passive: true, signal });
  }

  async loadBuffers() {
    if (!this.audioContext) return;

    await Promise.all(
      Object.entries(this.soundPaths).map(async ([name, path]) => {
        try {
          const response = await fetch(path);
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          const encodedAudio = await response.arrayBuffer();
          const buffer = await this.audioContext.decodeAudioData(encodedAudio);
          if (!this.enabled || this.eventController.signal.aborted) return;
          this.buffers.set(name, buffer);
        } catch (error) {
          console.error(`Could not load ${name} sound:`, error);
        }
      })
    );
  }

  play(name, { volume = 0.5, pitch = 1 } = {}) {
    if (!this.enabled || !this.audioContext) return;
    const buffer = this.buffers.get(name);
    if (!buffer) return;

    try {
      const source = this.audioContext.createBufferSource();
      const gain = this.audioContext.createGain();
      source.buffer = buffer;

      // Keep playbackRate at 1. Pitch is changed in cents through detune.
      source.playbackRate.value = 1;
      source.detune.value = 1200 * Math.log2(Math.max(0.01, pitch));
      gain.gain.value = Math.max(0, Math.min(1, volume));

      source.connect(gain);
      gain.connect(this.audioContext.destination);
      source.start(this.audioContext.currentTime);
    } catch (error) {
      console.warn(`Could not play ${name} sound:`, error);
    }
  }

  startFootsteps(speed, fullSpeed, volume = 0.32, pitchScale = 1) {
    this.footstepPitchScale = pitchScale;
    if (this.footstepSource) {
      this.updateFootstepPitch(speed, fullSpeed, pitchScale);
      if (this.footstepGain) this.footstepGain.gain.value = volume;
      return;
    }
    if (!this.enabled || !this.audioContext) return;
    const buffer = this.buffers.get("footsteps");
    if (!buffer) return;

    try {
      const source = this.audioContext.createBufferSource();
      const gain = this.audioContext.createGain();
      source.buffer = buffer;
      source.loop = true;
      source.playbackRate.value = 1;
      gain.gain.value = Math.max(0, Math.min(1, volume));

      this.footstepSource = source;
      this.footstepGain = gain;
      source.connect(gain);
      gain.connect(this.audioContext.destination);
      this.updateFootstepPitch(speed, fullSpeed, pitchScale);
      source.start(this.audioContext.currentTime);
    } catch (error) {
      console.warn("Could not start footsteps:", error);
    }
  }

  updateFootstepPitch(speed, fullSpeed, pitchScale = this.footstepPitchScale) {
    if (!this.footstepSource) return;
    this.footstepPitchScale = pitchScale;
    const speedRatio = Math.max(0, Math.min(1, speed / Math.max(fullSpeed, 0.001)));
    const pitch = (1 + (1.88 - 1) * speedRatio) * pitchScale;
    this.footstepSource.detune.value = 1200 * Math.log2(Math.max(0.01, pitch));
  }

  stopFootsteps() {
    if (!this.footstepSource || !this.audioContext) return;

    const source = this.footstepSource;
    const gain = this.footstepGain;
    const stopAt = this.audioContext.currentTime + 0.04;
    if (gain) {
      gain.gain.cancelScheduledValues(this.audioContext.currentTime);
      gain.gain.setTargetAtTime(0, this.audioContext.currentTime, 0.012);
    }
    source.stop(stopAt);
    this.footstepSource = null;
    this.footstepGain = null;
    this.footstepPitchScale = 1;
  }

  startFalling(volume = 0.24) {
    if (this.fallingSource || !this.enabled || !this.audioContext) return;
    const buffer = this.buffers.get("falling");
    if (!buffer) return;

    try {
      const source = this.audioContext.createBufferSource();
      const gain = this.audioContext.createGain();
      source.buffer = buffer;
      source.loop = true;
      source.playbackRate.value = 1;
      gain.gain.value = Math.max(0, Math.min(1, volume));

      this.fallingSource = source;
      this.fallingGain = gain;
      source.connect(gain);
      gain.connect(this.audioContext.destination);
      source.start(this.audioContext.currentTime);
    } catch (error) {
      console.warn("Could not start falling sound:", error);
    }
  }

  stopFalling() {
    if (!this.fallingSource || !this.audioContext) return;

    const source = this.fallingSource;
    const gain = this.fallingGain;
    const stopAt = this.audioContext.currentTime + 0.04;
    if (gain) {
      gain.gain.cancelScheduledValues(this.audioContext.currentTime);
      gain.gain.setTargetAtTime(0, this.audioContext.currentTime, 0.012);
    }
    source.stop(stopAt);
    this.fallingSource = null;
    this.fallingGain = null;
  }

  toggle(enabled) {
    this.enabled = enabled;
    if (!enabled) {
      this.stopFootsteps();
      this.stopFalling();
    }
  }

  dispose() {
    this.enabled = false;
    this.stopFootsteps();
    this.stopFalling();
    this.eventController.abort();
    try {
      const closing = this.audioContext?.close?.();
      if (closing?.catch) void closing.catch(() => {});
    } catch (error) {
      // The audio context may already be closed during route teardown.
    }
  }
}
