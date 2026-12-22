import { Howl, Howler } from 'howler';

export class AudioEngine {
  private currentTts: Howl | null = null;

  playTts(filename: string, onEnd?: () => void): void {
    this.stopTts();
    const safeName = encodeURIComponent(filename);
    this.currentTts = new Howl({
      src: [`/audio/tts/${safeName}`],
      html5: true,
      onend: () => onEnd?.(),
      onloaderror: () => onEnd?.(),
      onplayerror: () => onEnd?.(),
    });
    this.currentTts.play();
  }

  stopTts(): void {
    if (this.currentTts) {
      this.currentTts.stop();
      this.currentTts.unload();
      this.currentTts = null;
    }
  }

  setMuted(muted: boolean): void {
    Howler.mute(muted);
  }
}

export const audioEngine = new AudioEngine();
