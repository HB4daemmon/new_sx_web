import assert from 'node:assert/strict';
import sharp from 'sharp';

export async function assertIcyFox(png) {
  // At 390×844 CSS pixels this crop lies inside the fox's body, beneath its face.
  const pixels = await sharp(png).extract({ left: 162, top: 451, width: 50, height: 45 })
    .removeAlpha().raw().toBuffer();
  let icy = 0;
  for (let i = 0; i < pixels.length; i += 3) {
    const [red, green, blue] = pixels.subarray(i, i + 3);
    if (blue >= 90 && blue - red >= 23 && green - red >= 15) icy++;
  }
  assert.ok(icy > 350, `expected pixels from the ice-tinted fox, found ${icy}`);
}

export async function actionPixels(png, safeBottom = 0) {
  return sharp(png).extract({ left: 115, top: 780 - safeBottom, width: 160, height: 47 })
    .removeAlpha().raw().toBuffer();
}
