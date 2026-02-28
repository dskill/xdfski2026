export async function generateSprite(
  selfieDataUrl: string,
  playerId: string,
  clothingDescription?: string,
  trickDescription?: string
): Promise<string | null> {
  try {
    const res = await fetch('/api/generate-sprite', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ selfieDataUrl, playerId, clothingDescription, trickDescription }),
    });

    if (!res.ok) {
      console.error('Sprite generation failed:', await res.text());
      return null;
    }

    const { spriteUrl } = await res.json();
    return spriteUrl;
  } catch (e) {
    console.error('Sprite generation error:', e);
    return null;
  }
}
