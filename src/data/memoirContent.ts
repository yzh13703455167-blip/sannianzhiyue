export interface MemoirImage {
  src: string;
  fallbackSrc: string;
  alt: string;
}

export interface MemoirContent {
  title: string;
  body: string;
  quote: string;
  speaker: string;
  insight: string;
  images: MemoirImage[];
}

export const MEMOIR_BUCKET = 'realm-memoir-images';
export const MEMOIR_PUBLISHABLE_KEY = import.meta.env?.VITE_MEMOIR_KEY || '';
export const MAX_MEMOIR_IMAGES = 24;

export function isMemoirImagePath(path: unknown): path is string {
  return typeof path === 'string' && (
    /^story-images\/[0-9]+-[0-9]+-[a-f0-9]{12}\.(webp|jpg|png)$/.test(path) ||
    /^memoir-images\/[a-f0-9]{64}\.(webp|jpg|png)$/.test(path)
  );
}

export function parseMemoirContent(raw: unknown): MemoirContent | null {
  if (!raw || typeof raw !== 'object') return null;
  const {title, body, quote, speaker, insight, images} = raw as Record<string, unknown>;
  if (typeof title !== 'string' || !title.trim() || title.length > 120 ||
      typeof body !== 'string' || !body.trim() || body.length > 24000 ||
      typeof quote !== 'string' || quote.length > 12000 ||
      typeof speaker !== 'string' || speaker.length > 100 ||
      typeof insight !== 'string' || insight.length > 2000 ||
      !Array.isArray(images) || images.length > MAX_MEMOIR_IMAGES) return null;
  const checked: MemoirImage[] = [];
  for (const image of images) {
    if (!image || !isMemoirImagePath(image.src) || !isMemoirImagePath(image.fallbackSrc) ||
        typeof image.alt !== 'string' || image.alt.length > 160) return null;
    checked.push({src:image.src, fallbackSrc:image.fallbackSrc, alt:image.alt});
  }
  const bareQuote = (value: string) => value.trim().replace(/^[“”"]+|[“”"]+$/g,'').trim();
  return {title:title.trim(), body:body.trim(), quote:bareQuote(quote), speaker:speaker.trim(), insight:bareQuote(insight), images:checked};
}

export function memoirImageUrl(path: string, base: string): string {
  return path.startsWith('memoir-images/') ? '/'+path : base+path;
}
