#version 300 es
precision highp float;

//__MATERIAL_COMMON__

out vec4 outColor;

// ---------------------------------------------------------------------------
// Microstructure
//
// Three scales, all stretched along the flow axis by sampling
//     q = p - flow * dot(p, flow) * (1 - 1 / stretch)
// so the tooth is drawn into flow lines rather than sprinkled on. Amplitudes
// are normal-space tilts: 0.010 rad at the broad scale is visible at 100 % zoom
// on a 600 px body, while 0.0022 at the fine scale is close to one pixel and
// fades with the footprint. The roughness modulation below is what actually
// breaks the key streak into parallel lines; normals alone only wobble it.
// ---------------------------------------------------------------------------

vec3 microNormal(vec3 n, vec3 hp, float pixelWorld) {
    vec3 pBody = rotateZ(hp, -axisAngle());
    vec3 flowB = normalize(rotateZ(FLOW, -axisAngle()));

    vec3 qBroad = pBody - flowB * dot(pBody, flowB) * (1.0 - 1.0 / 2.2);
    vec3 qMedium = pBody - flowB * dot(pBody, flowB) * (1.0 - 1.0 / 1.6);

    vec3 g = vec3(0.0);
    g += noiseGrad(qBroad * 2.4, 0.018) * 0.016;
    g += noiseGrad(qMedium * 7.5, 0.009) * 0.008;

    // The fine octave is sub-pixel on the body: at full amplitude it aliases
    // into sparkle, which reads as render noise rather than tooling. It fades
    // out as soon as the pixel footprint approaches its wavelength.
    float fineFade = 1.0 - smoothstep(0.0011, 0.0030, pixelWorld);
    g += noiseGrad(pBody * 22.0, 0.004) * 0.0011 * fineFade;

    // Granular facets only where the shell has opened.
    float grainMask = uGrainOpen * smoothstep(0.36, 0.64,
        noise3(pBody * 3.2 + vec3(4.0, 8.0, 2.0)));
    g += noiseGrad(pBody * 8.5, 0.012) * 0.005 * grainMask;

    return normalize(n + rotateZ(g, axisAngle()));
}

// The specular reflection is the baked room sampled through the mip chain. The
// sharp lobe resolves the softbox and the strips; the broad tap is the satin
// halo. There is no separate wall term: the room's dim panels and its lower
// gradient are already in the texture, and adding them again lifted the dark
// side every time.

vec3 shadeMaterial(vec3 hp, vec3 rd, float dist, float pixelWorld, float t) {
    bool calibrate = uCalibrate > 0.5;
    vec3 Ng = calcNormal(hp, t);
    float ao = calibrate ? 1.0 : creaseOcclusion(hp, Ng, t);
    vec3 dBody = bodyDir(hp);

    float disperse = calibrate ? 0.0 : smoothstep(0.18, 0.96, uDispersion);
    float roughMod = 0.0;
    if (!calibrate) {
        vec3 flowB = normalize(rotateZ(FLOW, -axisAngle()));
        vec3 qRough = dBody - flowB * dot(dBody, flowB) * (1.0 - 1.0 / 2.2);
        roughMod = 0.03 * (noise3(qRough * 5.0) - 0.5) * (1.0 - smoothstep(0.0012, 0.0035, pixelWorld));
    }
    float roughness = clamp(0.28 + roughMod + 0.26 * disperse + uGrainOpen * 0.06, 0.20, 0.63);

    vec3 N = calibrate ? Ng : microNormal(Ng, hp, pixelWorld);
    if (!calibrate) {
        vec3 creaseTilt = rotateZ(creaseGradient(dBody, t), axisAngle());
        N = normalize(N + creaseTilt * 0.016);
    }

    vec3 V = -rd;
    float NoV = clamp(dot(N, V), 1e-4, 1.0);
    vec3 F0 = vec3(0.35, 0.38, 0.42);
    vec3 F = F0 + (vec3(1.0) - F0) * pow(1.0 - NoV, 5.0);

    vec3 R = reflect(rd, N);

    // Synthesized dark satin graphite-titanium specular + cool-slate irradiance fill.
    vec3 spec = envLobe(R, roughness, 0.21) * F;
    vec3 diffuseFill = envTexture(N, 7.5) * vec3(0.046, 0.052, 0.060) * (1.0 - F0);
    vec3 col = (spec + diffuseFill) * ao;

    // Smooth grazing silhouette separation (no artificial horizon line).
    float grazing = pow(1.0 - NoV, 3.8);
    float rimWrap = 0.15 + 0.28 * clamp(N.y * 0.5 + 0.5, 0.0, 1.0);
    col += vec3(0.24, 0.29, 0.36) * grazing * rimWrap * mix(1.0, 0.40, disperse) * ao;

    // Amber is strictly a signal of active influence: zero at uEnergy = 0.
    float activeEnergy = smoothstep(0.04, 0.90, uEnergy);
    float prox = pow(clamp(dot(normalize(hp), uPinDir), 0.0, 1.0), 10.0);
    col += vec3(0.56, 0.37, 0.18) * activeEnergy * prox * (0.07 + 0.52 * grazing) * ao;

    // Smooth cohesion attenuation as Continuum hands visual dominance to the field.
    col *= mix(1.0, 0.34, disperse);
    return max(col, vec3(0.0));
}

float bayer4(vec2 fragCoord) {
    const float m[16] = float[16](
         0.0,  8.0,  2.0, 10.0,
        12.0,  4.0, 14.0,  6.0,
         3.0, 11.0,  1.0,  9.0,
        15.0,  7.0, 13.0,  5.0
    );
    int x = int(mod(fragCoord.x, 4.0));
    int y = int(mod(fragCoord.y, 4.0));
    return m[y * 4 + x] / 16.0;
}

float linearDepthToClip(float viewDepth) {
    float z = ((uFar + uNear) / (uFar - uNear)) -
              (2.0 * uFar * uNear) / ((uFar - uNear) * max(viewDepth, 1e-4));
    return clamp(z * 0.5 + 0.5, 0.0, 1.0);
}

void main() {
    vec2 uv = (gl_FragCoord.xy * 2.0 - uResolution) / uResolution.y;
    uv -= vec2(uShiftX * (uResolution.x / uResolution.y), uShiftY);
    vec3 ro = vec3(0.0, 0.0, uCamZ);
    vec3 rd = normalize(vec3(uv.x * uTanHalfFov, uv.y * uTanHalfFov, -1.0));

    const vec4 clearVoid = vec4(0.0);

    float boundR = coreBoundRadius(uTime);
    float b = dot(ro, rd);
    float c = dot(ro, ro) - boundR * boundR;
    float disc = b * b - c;

    if (disc < 0.0) {
        outColor = clearVoid;
        gl_FragDepth = 1.0;
        return;
    }

    float sq = sqrt(disc);
    float t0 = max(-b - sq, 0.0);
    float t1 = -b + sq;

    float t = t0;
    float bestD = 1e9;
    float bestT = t0;
    bool hit = false;

    for (int i = 0; i < 76; i++) {
        vec3 p = ro + rd * t;
        float d = coreSDF(p, uTime);
        if (d < bestD) {
            bestD = d;
            bestT = t;
        }

        float eps = 0.0007 + 0.0008 * t;
        if (d < eps) {
            hit = true;
            break;
        }

        // 0.42 leaves room for the displacement field's local slope; 0.52 was
        // fast enough to step through the crease walls and shatter the edge.
        t += max(d * 0.38, 0.0008);
        if (t > t1) break;
    }

    float dist = hit ? t : bestT;
    vec3 hp = ro + rd * dist;
    float pixelWorld = (2.0 * uTanHalfFov / uResolution.y) * max(dist, 0.25);

    if (!hit) {
        // Antialias the silhouette and let the grazing rim survive one pixel
        // outside the march, instead of painting a black cut-out.
        float aa = max(pixelWorld * 0.95, 0.0007);
        float cov = clamp(1.0 - bestD / aa, 0.0, 1.0);
        if (cov <= 0.002) {
            outColor = clearVoid;
            gl_FragDepth = 1.0;
            return;
        }
        vec3 n = calcNormal(hp, uTime);
        float NoV = clamp(dot(n, -rd), 1e-4, 1.0);
        vec3 F = vec3(0.35, 0.38, 0.42) + vec3(0.65, 0.62, 0.58) * pow(1.0 - NoV, 5.0);
        // A blurred fetch at the silhouette: the same room, but no hard mip
        // transition on the one-pixel antialias band.
        vec3 edge = tone(envTexture(reflect(rd, n), 4.0) * F * 0.10 * mix(1.0, 0.30, smoothstep(0.30, 1.0, uDispersion)));
        float a = cov * uExposure;
        outColor = vec4(edge * a, a);
        gl_FragDepth = linearDepthToClip(uCamZ - hp.z);
        return;
    }

    vec3 col = shadeMaterial(hp, rd, dist, pixelWorld, uTime);
    vec3 mapped = tone(col * uExposure);

    float dither = (bayer4(gl_FragCoord.xy) - 0.5) / 255.0;
    float alpha = uExposure;
    outColor = vec4((mapped + dither) * alpha, alpha);
    gl_FragDepth = linearDepthToClip(uCamZ - hp.z);
}
