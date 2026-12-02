#version 300 es
precision highp float;
precision highp int;

//__MATERIAL_COMMON__

uniform float uAspect;
uniform vec4  uTextRects[8];
uniform int   uTextRectCount;

out vec3  vColor;
out float vAlpha;
out float vGlint;
out float vSoft;

// ---------------------------------------------------------------------------
// Hashes / curl
// ---------------------------------------------------------------------------

uint pcg(uint v) {
    uint state = v * 747796405u + 2891336453u;
    uint word = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u;
    return (word >> 22u) ^ word;
}

float rnd(uint v) {
    return float(pcg(v)) * (1.0 / 4294967295.0);
}

float hash13i(ivec3 c) {
    uint h = uint(c.x) * 374761393u +
             uint(c.y) * 668265263u +
             uint(c.z) * 2147483647u;
    h = (h ^ (h >> 13)) * 1274126177u;
    h ^= h >> 16;
    return float(h) * (1.0 / 4294967295.0);
}

vec4 vnoiseGrad(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    vec3 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);

    ivec3 ii = ivec3(i);
    float v000 = hash13i(ii + ivec3(0, 0, 0));
    float v100 = hash13i(ii + ivec3(1, 0, 0));
    float v010 = hash13i(ii + ivec3(0, 1, 0));
    float v110 = hash13i(ii + ivec3(1, 1, 0));
    float v001 = hash13i(ii + ivec3(0, 0, 1));
    float v101 = hash13i(ii + ivec3(1, 0, 1));
    float v011 = hash13i(ii + ivec3(0, 1, 1));
    float v111 = hash13i(ii + ivec3(1, 1, 1));

    float x00 = mix(v000, v100, u.x);
    float x10 = mix(v010, v110, u.x);
    float x01 = mix(v001, v101, u.x);
    float x11 = mix(v011, v111, u.x);
    float y0 = mix(x00, x10, u.y);
    float y1 = mix(x01, x11, u.y);
    float val = mix(y0, y1, u.z);

    float dx = du.x * mix(
        mix(v100 - v000, v110 - v010, u.y),
        mix(v101 - v001, v111 - v011, u.y),
        u.z);
    float dy = du.y * mix(
        mix(v010 - v000, v110 - v100, u.x),
        mix(v011 - v001, v111 - v101, u.x),
        u.z);
    float dz = du.z * mix(
        mix(v001 - v000, v101 - v100, u.x),
        mix(v011 - v010, v111 - v110, u.x),
        u.y);

    return vec4(val, dx, dy, dz);
}

vec3 curlNoise(vec3 p) {
    vec3 c = vec3(0.0);
    float amp = 1.0;
    float freq = 0.78;

    for (int o = 0; o < 3; o++) {
        vec3 q = p * freq + vec3(0.0, uTime * 0.04, 0.0) * freq;
        vec4 a = vnoiseGrad(q);
        vec4 b = vnoiseGrad(q + vec3(31.4, 17.9, 3.7));
        vec4 d = vnoiseGrad(q + vec3(11.2, 41.5, 27.3));
        c += amp * freq * vec3(d.y - b.z, a.z - d.x, b.x - a.y);
        amp *= 0.52;
        freq *= 2.03;
    }

    return c;
}

void main() {
    uint id = uint(gl_VertexID);

    float h1 = rnd(id * 5u + 1u);
    float h2 = rnd(id * 5u + 2u);
    float h3 = rnd(id * 5u + 3u);
    float h4 = rnd(id * 5u + 4u);
    float h5 = rnd(id * 5u + 5u);
    float h6 = rnd(id * 11u + 17u);
    float h7 = rnd(id * 13u + 7u);

    float z = 2.0 * h1 - 1.0;
    float phi = TAU * h2;
    float s = sqrt(max(1.0 - z * z, 0.0));
    vec3 dir = vec3(s * cos(phi), z, s * sin(phi));

    MaterialSurface surface = materialSurface(dir, uTime);
    float surfR = surface.radius;

    // -----------------------------------------------------------------------
    // State B: Compact organic granular boundary on the canonical surface
    // -----------------------------------------------------------------------
    float crustField = fbm3(bodyDir(dir) * 2.7 + vec3(0.0, 0.0, uTime * 0.015));
    float restFade = smoothstep(0.02, 0.32, uDispersion);

    float innerR = 1.010 + (0.036 + 0.024 * crustField) * pow(h3, 2.2);
    float fringeR = 1.042 + (0.068 + 0.042 * crustField) * pow(h3, 1.4);
    float wispR = 1.095 + (0.085 + 0.055 * crustField) * h6;
    float tierA = step(0.66, h3);
    float tierB = step(0.93, h3);
    float skinRatio = mix(innerR, fringeR, tierA);
    skinRatio = mix(skinRatio, wispR, tierB);
    vec3 skinPos = dir * (surfR * skinRatio);

    // -----------------------------------------------------------------------
    // Synthesis (C + B + A): Three-scale hierarchy with organic density veins,
    // longitudinal erosion-to-tail gradient, and aerodynamic wake.
    // -----------------------------------------------------------------------
    float stream = smoothstep(0.42, 0.92, uDispersion);
    float originX = dot(dir, SIDE);
    float originY = dot(dir, BINORM);
    float originAngle = (abs(originX) + abs(originY) > 1e-6) ? atan(originY, originX) : 0.0;

    // Tier 1 (<0.28): Near-core erosion & structural bridge
    // Tier 2 (0.28..0.78): Mid-field directional flow (veins + broad carrier)
    // Tier 3 (>=0.78): Far-field atmospheric dust
    float isMid = step(0.28, h5);
    float isFar = step(0.78, h5);
    float isVein = isMid * (1.0 - isFar) * step(0.40, h6);

    float sMin = mix(-1.45, mix(-1.95, -2.30, isFar), isMid);
    float sMax = mix(1.05, mix(3.15, 3.65, isFar), isMid);
    float sPow = mix(1.22, mix(1.12, 0.95, isFar), isMid);
    float sCoord = mix(sMin, sMax, pow(h4, sPow));
    float sNorm = clamp((sCoord - sMin) / max(sMax - sMin, 0.01), 0.0, 1.0);

    // Organic density veins anchored to each particle's origin sector.
    float sector = floor(mod((originAngle / TAU + 0.5) * 5.0, 5.0));
    float veinAngle = (sector + 0.5) * (TAU / 5.0) - PI
                    + 0.46 * sin(sCoord * 1.10 + sector * 1.9 + uTime * 0.14)
                    + 0.18 * cos(sCoord * 2.2 + sector * 0.8);
    float broadAngle = originAngle
                     + mix(0.22, mix(0.36, 0.48, isFar), isMid) * sin(sCoord * 0.9 + uTime * 0.14)
                     + (h2 - 0.5) * mix(0.55, mix(0.85, 1.20, isFar), isMid);
    float chosenAngle = mix(broadAngle, veinAngle, isVein);
    vec3 sideDir = SIDE * cos(chosenAngle) + BINORM * sin(chosenAngle);

    float veinCoreR = 0.78 + 0.34 * sin(sCoord * 0.85 + sector * 1.4)
                    - 0.22 * smoothstep(0.55, 1.0, sNorm);
    float veinWidth = 0.17 + 0.25 * (0.5 + 0.5 * sin(sCoord * 1.65 + sector * 2.1));
    float veinR = veinCoreR + (h3 - 0.5) * veinWidth * 2.0;

    float rLow = mix(0.28, mix(0.48, 0.80, isFar), isMid);
    float rHigh = mix(1.02, mix(2.05, 2.55, isFar), isMid);
    float broadR = mix(rLow, rHigh, pow(h3, 0.76)) * mix(0.70, 1.15, sNorm);
    float crossR = max(0.28, mix(broadR, veinR, isVein));

    float wakeBand = smoothstep(-0.25, 0.35, sCoord) * (1.0 - smoothstep(0.85, 2.00, sCoord));
    crossR += wakeBand * (1.0 - smoothstep(0.22, 1.15, crossR)) * mix(0.36, 0.48, isMid);

    vec3 streamPos = FLOW * sCoord + sideDir * crossR;
    vec3 curl = curlNoise(streamPos * 0.68 + vec3(0.0, 0.0, uTime * 0.045));
    streamPos += (curl - FLOW * dot(curl, FLOW)) * mix(0.10, mix(0.16, 0.22, isFar), isMid);
    streamPos += flowVector(streamPos) * mix(0.07, 0.11, isMid);

    float release = particleReleaseWeight(stream, h7, surface.erosionFront);
    vec3 pos = mix(skinPos, streamPos, release);
    pos += dir * (0.20 * sin(PI * release) * (0.5 + 0.5 * surface.erosionFront));

    // Localized perturbation detachment (active even at d=0.55 where stream is small).
    float pd = length(dir - uPinDir);
    float near = exp(-pd * 3.8);
    float localLift = near * uDeform;
    vec3 liftDir = normalize(mix(dir, uPinDir, 0.55));
    pos += liftDir * localLift * (0.14 + 0.22 * h6) * (1.0 - 0.45 * stream);
    pos += normalize(cross(uPinDir, dir) + vec3(1e-4)) *
           localLift * 0.09 * sin(uTime * 0.8 + phi * 3.0) * (1.0 - stream);

    // C1 canonical outer clearance guard: never penetrates opaque core.
    float rPos = length(pos);
    float clearanceBound = coreBoundRadius(uTime) * 1.04;
    if ((release > 0.0001 || localLift > 0.001) && rPos < clearanceBound) {
        vec3 posDir = rPos > 1e-5 ? pos / rPos : dir;
        float minR = materialSurface(posDir, uTime).radius * 1.015;
        float deficit = minR - rPos;
        if (deficit > -0.06) {
            float push = 0.5 * (deficit + sqrt(deficit * deficit + 0.0004));
            pos = posDir * (rPos + push);
        }
    }

    float depth = max(uCamZ - pos.z, 1e-4);
    float rr = length(pos);

    vec3 sq = pos - FLOW * dot(pos, FLOW) * 0.68;
    float dCoarse = vnoiseGrad(sq * 1.05 + vec3(0.0, uTime * 0.02, 0.0)).x;
    float fieldDensity = smoothstep(0.24, 0.64, dCoarse);

    float longGrad = mix(1.38, 0.28, smoothstep(0.14, 0.96, sNorm));
    float perp = length(pos - FLOW * dot(pos, FLOW));
    float wakeVoid = 1.0 - 0.74 * wakeBand * (1.0 - smoothstep(0.32, 1.05, perp));

    float limb = 1.0 - smoothstep(0.08, 0.92, abs(normalize(pos).z));
    float skinAlpha = mix(0.62, 1.0, limb) * (0.78 + 0.52 * crustField);
    skinAlpha *= mix(1.0, 0.34, tierB);
    float tierAlphaScale = mix(1.38, mix(1.22, 0.45, isFar), isMid) * mix(1.0, 1.38, isVein);
    float streamAlpha = (0.58 + 0.92 * fieldDensity) * longGrad * wakeVoid * tierAlphaScale;

    float alpha = (0.30 + 0.46 * pow(h5, 0.85));
    alpha *= mix(skinAlpha, streamAlpha, release);
    alpha *= mix(1.0, 1.48, localLift * (1.0 - release));
    alpha *= 1.0 - smoothstep(3.00, 4.45, rr);
    alpha *= 1.0 - smoothstep(4.30, 8.90, depth);
    alpha *= mix(0.76, 1.0, max(restFade, localLift * 0.8));
    alpha = min(alpha, mix(0.64, 0.94, max(restFade, localLift * 0.6)));

    float ndcX = pos.x / (uTanHalfFov * uAspect * depth) + uShiftX;
    float ndcY = pos.y / (uTanHalfFov * depth) + uShiftY;
    float textMask = 1.0;
    for (int i = 0; i < 8; i++) {
        if (i >= uTextRectCount) break;
        vec4 r = uTextRects[i];
        float insideX = smoothstep(r.x - 0.004, r.x + 0.008, ndcX) *
                        (1.0 - smoothstep(r.z - 0.008, r.z + 0.004, ndcX));
        float insideY = smoothstep(r.y - 0.004, r.y + 0.008, ndcY) *
                        (1.0 - smoothstep(r.w - 0.008, r.w + 0.004, ndcY));
        textMask *= 1.0 - 0.65 * insideX * insideY;
    }
    alpha *= textMask;

    vec3 coreN = ellipsoidNormal(dir);
    vec3 fieldN = normalize(mix(normalize(pos), sideDir + vec3(0.0, 0.25, 0.40), 0.40));
    vec3 n = normalize(mix(coreN, fieldN, release));
    vec3 viewDir = normalize(vec3(0.0, 0.0, uCamZ) - pos);
    vec3 grainR = reflect(-viewDir, n);
    float grainNoV = clamp(dot(n, viewDir), 1e-4, 1.0);
    vec3 grainF = vec3(0.37, 0.40, 0.44) + vec3(0.63, 0.60, 0.56) * pow(1.0 - grainNoV, 5.0);
    vec3 grainEnv = envTexture(grainR, mix(2.4, 4.6, release)) * grainF;
    float rawLum = dot(grainEnv, vec3(0.2126, 0.7152, 0.0722)) * 2.2;
    float glint = clamp(rawLum / (1.0 + 0.70 * rawLum), 0.0, 0.90);

    float keyFacing = clamp(dot(n, normalize(KEY_C)), 0.0, 1.0);
    float along = clamp(dot(n, FLOW), 0.0, 1.0);
    float occlusion = mix(1.0, 0.62 + 0.38 * (1.0 - fieldDensity), release * 0.45);
    vec3 room = vec3(0.18, 0.20, 0.23) * (0.42 + 0.50 * keyFacing + 0.16 * along) * occlusion;

    float amberMask = smoothstep(0.20, 0.88, uEnergy) * pow(near, 3.2);
    vec3 cool = room
              + mix(vec3(0.15, 0.17, 0.19), vec3(0.80, 0.82, 0.85), glint)
                * (0.34 + 0.62 * glint);
    vec3 amber = vec3(0.78, 0.64, 0.47);
    vColor = mix(cool, amber, amberMask) * (0.76 + 0.48 * glint)
           * mix(1.0, 1.82, release * (1.0 - 0.38 * isFar))
           * mix(0.85, 1.0, max(restFade, amberMask));
    vGlint = glint * mix(0.50, 0.42, isFar * release);
    vSoft = mix(0.68, 1.0, release);
    float skinFade = mix(mix(0.55, 0.08, clamp(grainNoV, 0.0, 1.0)), 1.0, max(release, localLift * 0.85));
    vAlpha = clamp(alpha * skinFade * uExposure, 0.0, mix(0.58, 0.95, max(restFade, localLift * 0.6)));

    float ndcZ = ((uFar + uNear) / (uFar - uNear)) -
                 (2.0 * uFar * uNear) / ((uFar - uNear) * depth);
    gl_Position = vec4(ndcX, ndcY, ndcZ, 1.0);

    float pxScale = max(1.0, uResolution.y / 1080.0);
    float depthScale = clamp(3.35 / max(depth, 0.65), 0.65, 1.55);
    float tierSize = mix(mix(1.55, 2.75, h3), mix(mix(1.35, 2.55, h3), mix(0.85, 1.32, h3), isFar), isMid);
    float sizePx = tierSize * pxScale * depthScale;
    sizePx *= mix(0.76, 1.12, release);
    if (sizePx < 1.0) vAlpha *= clamp(sizePx, 0.55, 1.0);
    gl_PointSize = clamp(sizePx, 0.85, 3.4 * pxScale);
}
