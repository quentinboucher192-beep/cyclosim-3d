// gl.cjs <a.frag…>: do these compile?
const fs = require('fs');
const { chromium } = require(process.env.PW || 'playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage();
  for (const f of process.argv.slice(2)) {
    const r = await p.evaluate((s) => {
      const g = document.createElement('canvas').getContext('webgl2');
      const q = g.createShader(g.FRAGMENT_SHADER);
      g.shaderSource(q, s); g.compileShader(q);
      return g.getShaderParameter(q, g.COMPILE_STATUS) ? 'ok' : g.getShaderInfoLog(q);
    }, fs.readFileSync(f, 'utf8'));
    console.log(f.split('/').pop(), r);
  }
  await b.close();
})();
