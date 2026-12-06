// Which lecture links Knowsis Web can read today. A public YouTube link goes straight to Gemini; anything else
// needs the file itself or Knowsis Local's Companion, which downloads with the person's own sign-in.

const YOUTUBE = /^(?:https?:)?\/\/(?:(?:www|m|music)\.)?(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|embed\/|v\/|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/i;

export type LinkCheck =
  | { ok: true; videoId: string; url: string; title?: string; channel?: string }
  | { ok: false; message: string };

export function youtubeId(link: string): string | undefined {
  return YOUTUBE.exec(link.trim())?.[1];
}

const ELSEWHERE =
  'Knowsis Web reads public YouTube links. For Google Drive, MDCU E-Learning or another site, upload the video file, or use Knowsis Local: its Companion downloads with your own sign-in.';

/**
 * Checks a link before any model sees it. YouTube's oEmbed answers for public and unlisted videos and refuses private
 * ones, so a private video gets a clear message instead of a failed transcription.
 */
export async function checkLectureLink(link: string, fetch: typeof globalThis.fetch = globalThis.fetch): Promise<LinkCheck> {
  const videoId = youtubeId(link);
  if (!videoId) return { ok: false, message: ELSEWHERE };
  const url = `https://www.youtube.com/watch?v=${videoId}`;
  try {
    const response = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url)}`);
    if (response.status === 401 || response.status === 403) {
      return { ok: false, message: 'This video is private, so Gemini cannot read it. Upload the file instead, or use Knowsis Local’s Companion.' };
    }
    if (response.status === 404) return { ok: false, message: 'YouTube has no public video at that link. Check the link, or upload the file instead.' };
    if (!response.ok) return { ok: true, videoId, url };
    const meta = (await response.json()) as { title?: string; author_name?: string };
    return { ok: true, videoId, url, ...(meta.title ? { title: meta.title } : {}), ...(meta.author_name ? { channel: meta.author_name } : {}) };
  } catch {
    // oEmbed unreachable (offline, blocked): let the transcriber try and explain its own error.
    return { ok: true, videoId, url };
  }
}

/** What the Check button says in Knowsis Local for a link Gemini cannot read: the Companion can, so point at its button. */
export const FETCH_ON_THIS_COMPUTER = 'Gemini reads only public YouTube links. To fetch this link, press “Start: fetch and transcribe on this computer”.';

export const NOT_PUBLIC =
  'Gemini reads only public YouTube videos. For an unlisted or private video, upload the file instead, or use Knowsis Local’s Companion.';
