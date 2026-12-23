// Two cascades of sun shadows: a sharp one around the rider (a few metres
// of road, the rider, the bike), a wider one for the houses and the trees
// further along. Two directional lights, the same sun: every lit material
// takes the near one inside its shadow box (fading out at its edges) and
// the far one elsewhere. The shader chunk of the lights is patched once;
// it only changes programs that have exactly two shadowed directional
// lights (the world), not the rider preview.
import * as THREE from 'three';

let done = false;

export function installShadowCascades() {
  if (done) return;
  done = true;
  let c = THREE.ShaderChunk.lights_fragment_begin;
  const loop = '#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )';
  const shadow = 'directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ]';
  const a = c.indexOf(loop), b = c.indexOf(shadow);
  if (a < 0 || b < 0) {
    console.warn('shadow cascades: lights chunk not as expected');
    return;
  }
  const e = c.indexOf('\n', b);
  // (a pixel reads one shadow map, both only where they fade into each
  // other)
  const line = c.slice(b, e);
  const one = line.replace('directLight.visible && receiveShadow', 'directLight.visible && receiveShadow && ( UNROLLED_LOOP_INDEX == 0 ? csmW0 > 0.0 : csmW0 < 1.0 )');
  c =
    c.slice(0, a + loop.length) +
    `
	#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS == 2
	vec3 csmP = vDirectionalShadowCoord[ 0 ].xyz / vDirectionalShadowCoord[ 0 ].w;
	float csmW0 = smoothstep( 0.0, 0.1, min( min( csmP.x, 1.0 - csmP.x ), min( csmP.y, 1.0 - csmP.y ) ) ) * step( csmP.z, 1.0 );
	#endif` +
    c.slice(a + loop.length, b) +
    `
		#if NUM_DIR_LIGHT_SHADOWS == 2
		${one}
		directLight.color *= UNROLLED_LOOP_INDEX == 0 ? csmW0 : 1.0 - csmW0;
		#else
		${line}
		#endif
` +
    c.slice(e + 1);
  THREE.ShaderChunk.lights_fragment_begin = c;
  // Pictures that complete one another (uFine.w: see weather.js): three
  // readings, turned otherwise in each picture, are softer in the end than five
  // that are always the same.
  const p = THREE.ShaderChunk.shadowmap_pars_fragment, from = p.indexOf('float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;'), five = p.indexOf('shadow = (', from), to = p.indexOf(') * 0.2;', five);
  if (from < 0 || five < 0 || to < 0) {
    console.warn('shadow cascades: shadow chunk not as expected');
    return;
  }
  const tap = (i) => `texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( ${i}, 3, phi ) * radius, shadowCoord.z ) )`;
  THREE.ShaderChunk.shadowmap_pars_fragment =
    p.slice(0, from) +
    `#ifdef ON_GRASS
				// (blades of grass spread the edge of a shade; the near map has pixels
				// eight times as small)
				radius *= shadowRadius > 1.55 ? 5.0 : 1.4;
				#endif
				float phi;
				#ifdef FINE_GRAIN
				if ( uFine.w > 0.5 ) {
					phi = interleavedGradientNoise( gl_FragCoord.xy + uFine.z ) * PI2;
					return mix( 1.0, ( ${tap(0)} + ${tap(1)} + ${tap(2)} ) / 3.0, shadowIntensity );
				}
				#endif
				phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;
				` +
    p.slice(five);
}
