import type { DistrictId } from "../entities/types.ts";
import type { AudioAdapter } from "../systems/AudioSystem.ts";

const DISTRICT_FREQS: Record<DistrictId, number> = {
  downtown: 110,
  residential: 130.81,
  industrial: 82.41,
  harbor: 98.0,
};

const AUDIO_KEYS = [
  "footstep",
  "pistol",
  "smg",
  "shotgun",
  "melee",
  "ui_click",
  "pickup",
  "mission_complete",
  "mission_failed",
  "siren",
  "engine",
];

/**
 * Pure Web Audio API implementation of AudioAdapter (zero Phaser dependency).
 */
export class WebAudioAdapter implements AudioAdapter {
  private ctx: AudioContext | null = null;
  private readonly buffers = new Map<string, AudioBuffer>();
  private loadingStarted = false;

  private masterVol = 0.8;
  private musicVol = 0.5;
  private sfxVol = 0.85;
  private unlocked = false;

  private engineSource: AudioBufferSourceNode | null = null;
  private engineGain: GainNode | null = null;
  private sirenSource: AudioBufferSourceNode | null = null;
  private sirenGain: GainNode | null = null;
  private musicOsc: OscillatorNode | null = null;
  private musicGain: GainNode | null = null;
  private currentDistrict: DistrictId | null = null;

  unlock(): void {
    this.unlocked = true;
    if (typeof window === "undefined") return;
    const AudioCtx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === "suspended") {
      void this.ctx.resume();
    }
    if (!this.loadingStarted) {
      this.loadingStarted = true;
      void this.preloadAll();
    }
  }

  setVolumes(master: number, music: number, sfx: number): void {
    this.masterVol = master;
    this.musicVol = music;
    this.sfxVol = sfx;
    if (this.musicGain) {
      this.musicGain.gain.value = this.masterVol * this.musicVol * 0.05;
    }
  }

  playSfx(key: string, volume = 0.75, rate = 1): void {
    if (!this.unlocked || !this.ctx) return;
    const buf = this.buffers.get(key);
    if (!buf) return;
    const vol = volume * this.masterVol * this.sfxVol;
    if (vol <= 0.005) return;

    const src = this.ctx.createBufferSource();
    const gain = this.ctx.createGain();
    src.buffer = buf;
    src.playbackRate.value = rate;
    gain.gain.value = vol;
    src.connect(gain);
    gain.connect(this.ctx.destination);
    src.start();
  }

  updateEngineLoop(active: boolean, volume: number, rate: number): void {
    if (!this.unlocked || !this.ctx) return;
    const buf = this.buffers.get("engine");
    if (!buf) return;

    if (!active) {
      if (this.engineGain) this.engineGain.gain.value = 0;
      return;
    }

    if (!this.engineSource) {
      this.engineSource = this.ctx.createBufferSource();
      this.engineSource.buffer = buf;
      this.engineSource.loop = true;
      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0;
      this.engineSource.connect(this.engineGain);
      this.engineGain.connect(this.ctx.destination);
      this.engineSource.start();
    }
    if (this.engineGain) {
      this.engineGain.gain.value = volume * this.masterVol * this.sfxVol;
    }
    if (this.engineSource) {
      this.engineSource.playbackRate.value = rate;
    }
  }

  updateSirenLoop(active: boolean, volume: number): void {
    if (!this.unlocked || !this.ctx) return;
    const buf = this.buffers.get("siren");
    if (!buf) return;

    if (!active) {
      if (this.sirenGain) this.sirenGain.gain.value = 0;
      return;
    }

    if (!this.sirenSource) {
      this.sirenSource = this.ctx.createBufferSource();
      this.sirenSource.buffer = buf;
      this.sirenSource.loop = true;
      this.sirenGain = this.ctx.createGain();
      this.sirenGain.gain.value = 0;
      this.sirenSource.connect(this.sirenGain);
      this.sirenGain.connect(this.ctx.destination);
      this.sirenSource.start();
    }
    if (this.sirenGain) {
      this.sirenGain.gain.value = volume * this.masterVol * this.sfxVol;
    }
  }

  setDistrictMusic(district: DistrictId, active: boolean): void {
    if (!this.unlocked || !this.ctx) return;
    if (!active || this.masterVol * this.musicVol <= 0.005) {
      if (this.musicGain) this.musicGain.gain.value = 0;
      return;
    }

    if (!this.musicOsc) {
      try {
        const osc = this.ctx.createOscillator();
        const filter = this.ctx.createBiquadFilter();
        const gain = this.ctx.createGain();
        osc.type = "triangle";
        filter.type = "lowpass";
        filter.frequency.value = 260;
        gain.gain.value = this.masterVol * this.musicVol * 0.05;
        osc.connect(filter);
        filter.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start();
        this.musicOsc = osc;
        this.musicGain = gain;
      } catch {
        return;
      }
    }

    if (this.musicOsc && this.currentDistrict !== district) {
      this.currentDistrict = district;
      this.musicOsc.frequency.setTargetAtTime(
        DISTRICT_FREQS[district],
        this.ctx.currentTime,
        0.4,
      );
    }
    if (this.musicGain) {
      this.musicGain.gain.value = this.masterVol * this.musicVol * 0.05;
    }
  }

  destroy(): void {
    try {
      this.engineSource?.stop();
      this.sirenSource?.stop();
      this.musicOsc?.stop();
      void this.ctx?.close();
    } catch {
      // ignore teardown errors
    }
    this.ctx = null;
  }

  private async preloadAll(): Promise<void> {
    if (!this.ctx) return;
    await Promise.all(
      AUDIO_KEYS.map(async (key) => {
        try {
          const res = await fetch(`./assets/audio/${key}.wav`);
          if (!res.ok || !this.ctx) return;
          const arr = await res.arrayBuffer();
          const decoded = await this.ctx.decodeAudioData(arr);
          this.buffers.set(key, decoded);
        } catch {
          // ignore offline/headless audio decoding issues
        }
      }),
    );
  }
}
