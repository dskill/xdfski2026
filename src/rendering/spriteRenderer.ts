// Sprite sheet loader + animator
// Each sprite sheet is 192x64 (3 frames of 64x64)

const spriteCache = new Map<string, HTMLImageElement>();
const loadingSprites = new Set<string>();

export function loadSprite(url: string): HTMLImageElement | null {
  if (spriteCache.has(url)) return spriteCache.get(url)!;

  if (!loadingSprites.has(url)) {
    loadingSprites.add(url);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      spriteCache.set(url, img);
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
  frame: number, // 0, 1, or 2
  scale: number = 1,
  flipX: boolean = false
) {
  const img = loadSprite(url);
  if (!img) return;

  const frameWidth = img.width / 3;
  const frameHeight = img.height;
  const drawWidth = frameWidth * scale;
  const drawHeight = frameHeight * scale;

  ctx.save();
  if (flipX) {
    ctx.translate(x, y - drawHeight);
    ctx.scale(-1, 1);
    ctx.drawImage(
      img,
      frame * frameWidth, 0, frameWidth, frameHeight,
      -drawWidth / 2, 0, drawWidth, drawHeight
    );
  } else {
    ctx.drawImage(
      img,
      frame * frameWidth, 0, frameWidth, frameHeight,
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
