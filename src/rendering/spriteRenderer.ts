// Sprite sheet loader + animator
// Sprite sheets: 256x64 (4 frames of 64x64) or legacy 192x64 (3 frames)

const spriteCache = new Map<string, HTMLImageElement>();
const loadingSprites = new Set<string>();

function removeWhiteBackground(img: HTMLImageElement): HTMLImageElement {
  const canvas = document.createElement('canvas');
  canvas.width = img.width;
  canvas.height = img.height;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, 0, 0);
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const { data, width, height } = imageData;

  const visited = new Uint8Array(width * height);
  const queue: number[] = [];

  const isWhiteish = (idx: number) =>
    data[idx] > 240 && data[idx + 1] > 240 && data[idx + 2] > 240;

  // Seed BFS from all edge pixels that are white-ish
  for (let x = 0; x < width; x++) {
    for (const y of [0, height - 1]) {
      const pi = y * width + x;
      const di = pi * 4;
      if (isWhiteish(di)) { queue.push(pi); visited[pi] = 1; }
    }
  }
  for (let y = 0; y < height; y++) {
    for (const x of [0, width - 1]) {
      const pi = y * width + x;
      const di = pi * 4;
      if (isWhiteish(di) && !visited[pi]) { queue.push(pi); visited[pi] = 1; }
    }
  }

  // BFS flood fill
  while (queue.length > 0) {
    const pi = queue.shift()!;
    data[pi * 4 + 3] = 0; // set alpha to 0
    const px = pi % width;
    const py = (pi - px) / width;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = px + dx;
      const ny = py + dy;
      if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
        const ni = ny * width + nx;
        if (!visited[ni] && isWhiteish(ni * 4)) {
          visited[ni] = 1;
          queue.push(ni);
        }
      }
    }
  }

  ctx.putImageData(imageData, 0, 0);
  const processed = new Image();
  processed.src = canvas.toDataURL();
  return processed;
}

export function loadSprite(url: string): HTMLImageElement | null {
  if (spriteCache.has(url)) return spriteCache.get(url)!;

  if (!loadingSprites.has(url)) {
    loadingSprites.add(url);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const processed = removeWhiteBackground(img);
      spriteCache.set(url, processed);
      loadingSprites.delete(url);
    };
    img.onerror = () => {
      loadingSprites.delete(url);
    };
    img.src = url;
  }

  return null;
}

export function drawSprite(
  ctx: CanvasRenderingContext2D,
  url: string,
  x: number,
  y: number,
  frame: number, // 0, 1, 2, or 3 (trick)
  scale: number = 1,
  flipX: boolean = false
) {
  const img = loadSprite(url);
  if (!img) return;

  // Detect 4-frame (256x64) vs legacy 3-frame (192x64) sheets
  const numFrames = (img.width / img.height) > 3.5 ? 4 : 3;
  const frameWidth = img.width / numFrames;
  const frameHeight = img.height;
  // Clamp frame index to available frames
  const safeFrame = Math.min(frame, numFrames - 1);
  const drawWidth = frameWidth * scale;
  const drawHeight = frameHeight * scale;

  ctx.save();
  if (flipX) {
    ctx.translate(x, y - drawHeight);
    ctx.scale(-1, 1);
    ctx.drawImage(
      img,
      safeFrame * frameWidth, 0, frameWidth, frameHeight,
      -drawWidth / 2, 0, drawWidth, drawHeight
    );
  } else {
    ctx.drawImage(
      img,
      safeFrame * frameWidth, 0, frameWidth, frameHeight,
      x - drawWidth / 2, y - drawHeight, drawWidth, drawHeight
    );
  }
  ctx.restore();
}

// Get animation frame based on ball state
export function getSpriteFrame(vx: number, vy: number, atRest: boolean): number {
  if (atRest) return 0; // idle
  const speed = Math.sqrt(vx * vx + vy * vy);
  if (speed < 2) return 0;
  // Alternate between swing frames based on time
  return Math.floor(Date.now() / 200) % 2 === 0 ? 1 : 2;
}
