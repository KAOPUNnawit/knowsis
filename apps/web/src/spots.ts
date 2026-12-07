import { type SpotItem, type TextRun, readStation } from '@knowsis/pipelines';
import { openPdf, toJpeg } from './pdf.ts';

/** A spot-test station from a key's page: its questions, and the page's picture with every arrow and label. */
export interface ReadStation {
  page: number;
  items: SpotItem[];
  photo: Blob;
}

const WIDTH = 1600;
const distance = (data: Uint8ClampedArray, i: number) => 765 - data[i]! - data[i + 1]! - data[i + 2]!;

/** The average colour of what is drawn in a box, leaving out the white paper. */
function inkIn({ data, width }: ImageData, [x0, y0, x1, y1]: number[]): TextRun['ink'] {
  const sum = [0, 0, 0];
  let n = 0;
  for (let y = Math.max(0, Math.floor(y0!)); y < y1!; y++) {
    for (let x = Math.max(0, Math.floor(x0!)); x < Math.min(width, x1!); x++) {
      const i = (y * width + x) * 4;
      if (!(distance(data, i) > 240)) continue;
      for (const c of [0, 1, 2]) sum[c]! += data[i + c]!;
      n++;
    }
  }
  return n ? [sum[0]! / n, sum[1]! / n, sum[2]! / n] : [0, 0, 0];
}

/** The box that holds everything drawn, or undefined for a blank page. */
function drawnBox({ data, width, height }: ImageData) {
  let [x0, y0, x1, y1] = [width, height, -1, -1];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (distance(data, (y * width + x) * 4) < 30) continue;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = y;
    }
  }
  return x1 < 0 ? undefined : { x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 };
}

/** Reads every station of a typed spot-test key, in the key's order. Pages with no question or no picture are left out. */
export async function readSpotPdf(bytes: Uint8Array, onPage: (done: number, total: number) => void = () => {}): Promise<ReadStation[]> {
  const task = openPdf(bytes);
  const doc = await task.promise;
  const stations: ReadStation[] = [];
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const viewport = page.getViewport({ scale: WIDTH / page.getViewport({ scale: 1 }).width });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      await page.render({ canvas, viewport, background: '#ffffff' }).promise;
      const context = canvas.getContext('2d')!;
      const drawn = context.getImageData(0, 0, canvas.width, canvas.height);
      // From a run's baseline, down past its descenders and up past its capitals.
      const box = ({ x, y, width, height }: Omit<TextRun, 'ink'>) => {
        const [left, bottom] = viewport.convertToViewportPoint(x, y - height * 0.3) as [number, number];
        const [right, top] = viewport.convertToViewportPoint(x + width, y + height) as [number, number];
        return [left, top, right, bottom];
      };
      const runs = (await page.getTextContent()).items.flatMap((item) => {
        if (!('str' in item) || !item.str.trim()) return [];
        const run = { text: item.str, x: item.transform[4] as number, y: item.transform[5] as number, width: item.width, height: item.height };
        return [{ ...run, ink: inkIn(drawn, box(run)) }];
      });
      const station = readStation(runs);
      if (station) {
        // What is left after the typed text is the picture, whole: no arrow or letter can be cropped off it.
        context.fillStyle = '#ffffff';
        for (const run of station.typed) {
          const [left, top, right, bottom] = box(run) as [number, number, number, number];
          context.fillRect(left - 2, top - 2, right - left + 4, bottom - top + 4);
        }
        const picture = drawnBox(context.getImageData(0, 0, canvas.width, canvas.height));
        if (picture) {
          const photo = document.createElement('canvas');
          [photo.width, photo.height] = [picture.width, picture.height];
          photo.getContext('2d')!.drawImage(canvas, picture.x, picture.y, picture.width, picture.height, 0, 0, picture.width, picture.height);
          stations.push({ page: n, items: station.items, photo: await toJpeg(photo) });
        }
      }
      page.cleanup();
      onPage(n, doc.numPages);
    }
  } finally {
    await task.destroy();
  }
  return stations;
}
