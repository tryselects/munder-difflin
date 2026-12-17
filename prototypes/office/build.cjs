// One local HTML file. No dev server or app credentials needed.
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');
const out = path.resolve(process.argv[2] || path.join(__dirname, 'dist/index.html'));
const { outputFiles } = buildSync({
  absWorkingDir: __dirname,
  entryPoints: ['office.jsx'],
  bundle: true,
  minify: true,
  write: false,
  outdir: 'dist',
  loader: { '.png': 'dataurl', '.woff2': 'dataurl', '.svg': 'dataurl' },
  define: { 'process.env.NODE_ENV': '"production"' },
});
const source = (ext) => outputFiles.find((f) => f.path.endsWith(ext)).text;
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(
  out,
  `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Shorts Studio · Office prototypes</title><style>${source('.css')}</style></head>
<body><div id="root"></div><script>${source('.js').replace(/<\/script/gi, '<\\/script')}</script></body></html>`,
);
console.log(out);
