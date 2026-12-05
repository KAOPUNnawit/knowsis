// The YouTube IFrame Player API behind three methods, so the Lecture screen can seek and read the time without
// knowing which player it drives.
export interface VideoPlayer {
  seek(seconds: number): void;
  duration(): number;
  destroy(): void;
}

interface YTPlayer {
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  playVideo(): void;
  getDuration(): number;
  destroy(): void;
}
declare global {
  interface Window {
    YT?: { Player: new (el: HTMLElement, options: object) => YTPlayer };
    onYouTubeIframeAPIReady?: () => void;
  }
}

let api: Promise<void> | undefined;
function loadApi(): Promise<void> {
  api ??= new Promise((done, fail) => {
    if (window.YT?.Player) return done();
    window.onYouTubeIframeAPIReady = () => done();
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.onerror = () => fail(new Error('Could not load the YouTube player. Check the internet connection.'));
    document.head.append(script);
  });
  return api;
}

export async function youtubePlayer(el: HTMLElement, videoId: string): Promise<VideoPlayer> {
  await loadApi();
  return new Promise((done) => {
    const player: YTPlayer = new window.YT!.Player(el, {
      videoId,
      playerVars: { rel: 0, playsinline: 1 },
      events: {
        onReady: () =>
          done({
            seek: (seconds) => {
              player.seekTo(seconds, true);
              player.playVideo();
            },
            duration: () => player.getDuration(),
            destroy: () => player.destroy(),
          }),
      },
    });
  });
}

/** A plain HTML5 video for a lecture file on this computer. */
export function filePlayer(el: HTMLElement, url: string): VideoPlayer {
  const video = document.createElement('video');
  video.controls = true;
  video.src = url;
  video.playsInline = true;
  el.replaceChildren(video);
  return {
    seek(seconds) {
      video.currentTime = seconds;
      void video.play().catch(() => {});
    },
    duration: () => (Number.isFinite(video.duration) ? video.duration : 0),
    destroy: () => video.remove(),
  };
}
