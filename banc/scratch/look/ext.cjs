const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage();
  console.log(JSON.stringify(await p.evaluate(() => {
    const g = document.createElement('canvas').getContext('webgl2');
    return { clip: !!g.getExtension('EXT_clip_control'), hf: !!g.getExtension('EXT_color_buffer_float'), hfb: !!g.getExtension('EXT_float_blend'), lin: !!g.getExtension('OES_texture_float_linear'), samples: [...g.getInternalformatParameter(g.RENDERBUFFER, g.RGBA16F, g.SAMPLES)], r11: [...(g.getInternalformatParameter(g.RENDERBUFFER, g.R11F_G11F_B10F, g.SAMPLES) || [])], d32: [...g.getInternalformatParameter(g.RENDERBUFFER, g.DEPTH_COMPONENT32F, g.SAMPLES)], tex: g.getParameter(g.MAX_TEXTURE_IMAGE_UNITS), layers: g.getParameter(g.MAX_ARRAY_TEXTURE_LAYERS), timer: !!g.getExtension('EXT_disjoint_timer_query_webgl2') };
  })));
  await b.close();
})();
