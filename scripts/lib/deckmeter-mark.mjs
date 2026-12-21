// Three rising meters. Use the same geometry in the app, action list and press art.
export function meterMark(colors = ["#FFB59E", "#33D9FF", "#D08AFF"]) {
  return [26, 17, 8]
    .map(
      (y, i) =>
        `<path d="M${8 + i * 14} 39V${y}" stroke="${colors[i]}" stroke-width="9" stroke-linecap="round"/>`,
    )
    .join("");
}

export const pluginArtwork = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 64 64">
  <defs><linearGradient id="face" x2=".7" y2="1"><stop stop-color="#232E43"/><stop offset="1" stop-color="#070B14"/></linearGradient></defs>
  <rect width="64" height="64" rx="13" fill="url(#face)"/>
  <g transform="translate(14 8) skewX(-10)">${meterMark()}</g>
</svg>
`;
export const categoryArtwork = `<svg xmlns="http://www.w3.org/2000/svg" width="56" height="56" viewBox="0 0 56 56">
  <g transform="translate(10 4) skewX(-10)">${meterMark(Array(3).fill("#FFFFFF"))}</g>
</svg>
`;
