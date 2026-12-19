import Phaser from "phaser";
import type { DistrictId } from "../entities/types.ts";
import type { AudioAdapter } from "../systems/AudioSystem.ts";

const DISTRICT_FREQS: Record<DistrictId, number> = {
  downtown: 110,
  residential: 130.81,
  industrial: 82.41,
  harbor: 98.0,
};

export class PhaserAudioAdapter implements AudioAdapter {
  private readonly scene: Phaser.Scene;
  private masterVol = 0.8;
  private musicVol = 0.5;
  private sfxVol = 0.85;
  private unlocked = false;
  private engineSound: Phaser.Sound.BaseSound | null = null;
  private sirenSound: Phaser.Sound.BaseSound | null = null;
  private musicOsc: OscillatorNode | null = null;
  private musicGain: GainNode | null = null;
  private currentDistrict: DistrictId | null = null;

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
  }

  unlock(): void {
    this.unlocked = true;
    const snd = this.scene.sound as Phaser.Sound.WebAudioSoundManager;
    if (snd && snd.context && snd.context.state === "suspended") {
      void snd.context.resume();
    }
  }

  setVolumes(master: number, music: number, sfx: number): void {
    this.masterVol = master;
    this.musicVol = music;
    this.sfxVol = sfx;
    if (this.musicGain) {
      this.musicGain.gain.value = this.masterVol * this.musicVol * 0.06;
    }
  }

  playSfx(key: string, volume = 0.75, rate = 1): void {
    if (!this.unlocked || !this.scene.cache.audio.exists(key)) return;
    const vol = volume * this.masterVol * this.sfxVol;
    if (vol <= 0.005) return;
    this.scene.sound.play(key, { volume: vol, rate });
  }

  updateEngineLoop(active: boolean, volume: number, rate: number): void {
    if (!this.unlocked || !this.scene.cache.audio.exists("engine")) return;
    if (!this.engineSound) {
      this.engineSound = this.scene.sound.add("engine", {
        loop: true,
        volume: 0,
      });
    }
    const snd = this.engineSound as Phaser.Sound.WebAudioSound;
    if (!active) {
      if (snd.isPlaying) snd.stop();
      return;
    }
    const vol = volume * this.masterVol * this.sfxVol;
    if (!snd.isPlaying) {
      snd.play({ loop: true, volume: vol, rate });
    } else {
      snd.setVolume(vol);
      snd.setRate(rate);
    }
  }

  updateSirenLoop(active: boolean, volume: number): void {
    if (!this.unlocked || !this.scene.cache.audio.exists("siren")) return;
    if (!this.sirenSound) {
      this.sirenSound = this.scene.sound.add("siren", {
        loop: true,
        volume: 0,
      });
    }
    const snd = this.sirenSound as Phaser.Sound.WebAudioSound;
    if (!active) {
      if (snd.isPlaying) snd.stop();
      return;
    }
    const vol = volume * this.masterVol * this.sfxVol;
    if (!snd.isPlaying) {
      snd.play({ loop: true, volume: vol });
    } else {
      snd.setVolume(vol);
    }
  }

  setDistrictMusic(district: DistrictId, active: boolean): void {
    if (!this.unlocked) return;
    const sndMgr = this.scene.sound as Phaser.Sound.WebAudioSoundManager;
    const ctx = sndMgr?.context;
    if (!ctx) return;

    if (!active || this.masterVol * this.musicVol <= 0.005) {
      if (this.musicGain) this.musicGain.gain.value = 0;
      return;
    }

    if (!this.musicOsc) {
      try {
        const osc = ctx.createOscillator();
        const filter = ctx.createBiquadFilter();
        const gain = ctx.createGain();
        osc.type = "triangle";
        filter.type = "lowpass";
        filter.frequency.value = 260;
        gain.gain.value = this.masterVol * this.musicVol * 0.06;
        osc.connect(filter);
        filter.connect(gain);
        gain.connect(ctx.destination);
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
        ctx.currentTime,
        0.4,
      );
    }
    if (this.musicGain) {
      this.musicGain.gain.value = this.masterVol * this.musicVol * 0.06;
    }
  }

  destroy(): void {
    this.engineSound?.destroy();
    this.sirenSound?.destroy();
    this.engineSound = null;
    this.sirenSound = null;
    try {
      this.musicOsc?.stop();
      this.musicOsc?.disconnect();
      this.musicGain?.disconnect();
    } catch {
      // ignore audio teardown errors
    }
    this.musicOsc = null;
    this.musicGain = null;
  }
}
