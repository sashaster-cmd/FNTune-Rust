import fs from 'node:fs';
import path from 'node:path';
import { Resvg } from '@resvg/resvg-js';

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#231510"/>
      <stop offset="0.55" stop-color="#120d0b"/>
      <stop offset="1" stop-color="#08090c"/>
    </linearGradient>
    <radialGradient id="glow" cx="0.75" cy="0.18" r="0.8">
      <stop offset="0" stop-color="#ff8a3d" stop-opacity="0.5"/>
      <stop offset="1" stop-color="#ff8a3d" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="rust" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#ffd27a"/>
      <stop offset="0.5" stop-color="#ff8a3d"/>
      <stop offset="1" stop-color="#c6ff3d"/>
    </linearGradient>
  </defs>
  <rect width="512" height="512" rx="116" fill="url(#bg)"/>
  <rect width="512" height="512" rx="116" fill="url(#glow)"/>
  <rect x="8" y="8" width="496" height="496" rx="110" fill="none" stroke="#ffffff" stroke-opacity="0.1" stroke-width="3"/>
  <g fill="none" stroke="url(#rust)" stroke-width="16" stroke-linejoin="round">
    <path d="M256 70l162 94v184l-162 94-162-94V164z"/>
  </g>
  <circle cx="256" cy="256" r="86" fill="none" stroke="#ffffff" stroke-opacity="0.16" stroke-width="6" stroke-dasharray="12 16"/>
  <path d="M256 140v64M256 308v64M140 256h64M308 256h64" stroke="url(#rust)" stroke-width="18" stroke-linecap="round"/>
  <circle cx="256" cy="256" r="30" fill="#ff8a3d"/>
  <circle cx="256" cy="256" r="30" fill="none" stroke="#0b0f17" stroke-width="10"/>
  <path d="M116 116h50M116 116v50M396 116h-50M396 116v50M116 396h50M116 396v-50M396 396h-50M396 396v-50" stroke="#ffb454" stroke-opacity="0.65" stroke-width="8" stroke-linecap="round"/>
</svg>`;

const outDir = path.resolve('build');
fs.mkdirSync(outDir, { recursive: true });
const png = new Resvg(svg, { fitTo: { mode: 'width', value: 512 } }).render().asPng();
fs.writeFileSync(path.join(outDir, 'icon.png'), png);
console.log('build/icon.png written:', png.length, 'bytes');
