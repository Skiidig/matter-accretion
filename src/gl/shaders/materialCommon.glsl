// MATTER — shared material definition.
//
// Included by the core raymarcher and the particle vertex stage. One ellipsoid,
// one displacement field, one crease field, one flow axis, one studio. If the
// skin and the body are to remain one substance, this file is the reason.
//
// Units: body units, where the ellipsoid has radii 1.14 × 0.86 × 0.96.

const float PI = 3.14159265359;
const float TAU = 6.28318530718;
const float MIN_R = 0.86;
const vec3  RADII = vec3(1.14, 0.86, 0.96);
const float MAX_SCULPT_OFFSET = 0.16;
const float GRAIN_AMPLITUDE = 0.085;
const float MAX_EROSION = 0.34;

// The one flow axis the whole substance shares (world +X, tilted 18° up).
const vec3 FLOW = vec3(0.95106, 0.30902, 0.0);
const vec3 SIDE = vec3(-0.30902, 0.95106, 0.0);
const vec3 BINORM = vec3(0.0, 0.0, 1.0);

uniform vec2  uResolution;
uniform float uTime;
uniform float uDispersion;   // 0 dense body → 1 flowing field
uniform float uEnergy;       // smoothed pointer influence, 0..1
uniform float uDeform;       // spring-relaxed influence (slight overshoot)
uniform vec3  uPinDir;       // normalised world direction of the influence point
uniform float uCamZ;
uniform float uTanHalfFov;
uniform float uNear;
uniform float uFar;
uniform float uCoreScale;    // chapter scale × opening scale × material scale
uniform float uGrainOpen;    // 0 coherent body, 1 granular band open
uniform float uExposure;     // opening ramp, 0..1
uniform float uResidual;     // Return's memory of having been dispersed
uniform float uShiftX;       // optical center in NDC
uniform float uShiftY;
uniform float uCalibrate;    // 1 = smooth sphere, production environment and BRDF

// The studio is baked once at startup into an equirectangular texture. RGB is
// linear radiance (or gamma-encoded when the RGBA8 fallback is in use); alpha is
// strictly 0 everywhere (no idle warm contamination). uEnvScale/uEnvGamma decode
// the RGBA8 fallback.
uniform sampler2D uEnvTex;
uniform float uEnvScale;
uniform float uEnvGamma;

// Another 47 seconds, another turn. The rock is deliberately slower than the
// breathing: it changes which shoulder catches the key over a long look.
float axisAngle() {
    float rock = 0.44 * sin(uTime * (TAU / 47.0) + 0.55);
    float elong = smoothstep(0.45, 0.90, uDispersion) * 0.70;
    return rock + elong + 0.18 * uResidual;
}

vec3 rotateZ(vec3 v, float a) {
    float c = cos(a);
    float s = sin(a);
    return vec3(c * v.x - s * v.y, s * v.x + c * v.y, v.z);
}

vec3 ellipsoidRadii() {
    float elong = smoothstep(0.45, 0.90, uDispersion);
    return RADII * vec3(1.0 + 0.16 * elong, 1.0 - 0.50 * elong, 1.0 - 0.34 * elong);
}

vec3 bodyDir(vec3 dirWorld) {
    return normalize(rotateZ(dirWorld, -axisAngle()) / ellipsoidRadii());
}

vec3 ellipsoidNormal(vec3 dirWorld) {
    vec3 radii = ellipsoidRadii();
    vec3 local = rotateZ(dirWorld, -axisAngle());
    return normalize(rotateZ(local / (radii * radii), axisAngle()));
}

float bodyScale(float t) {
    // Breathing at 0.08 Hz, ±1.2 %. Frozen captures get a constant t.
    return uCoreScale * (1.0 + 0.012 * sin(t * 0.5027));
}

// ---------------------------------------------------------------------------
// Noise
// ---------------------------------------------------------------------------

float hash13(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
}

float noise3(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    vec3 u = f * f * (3.0 - 2.0 * f);

    float a = hash13(i + vec3(0.0, 0.0, 0.0));
    float b = hash13(i + vec3(1.0, 0.0, 0.0));
    float c = hash13(i + vec3(0.0, 1.0, 0.0));
    float d = hash13(i + vec3(1.0, 1.0, 0.0));
    float e = hash13(i + vec3(0.0, 0.0, 1.0));
    float f1 = hash13(i + vec3(1.0, 0.0, 1.0));
    float g = hash13(i + vec3(0.0, 1.0, 1.0));
    float h = hash13(i + vec3(1.0, 1.0, 1.0));

    return mix(
        mix(mix(a, b, u.x), mix(c, d, u.x), u.y),
        mix(mix(e, f1, u.x), mix(g, h, u.x), u.y),
        u.z);
}

float fbm3(vec3 p) {
    float sum = 0.0;
    float amp = 0.5;
    for (int i = 0; i < 3; i++) {
        sum += amp * noise3(p);
        p = p * 2.03 + vec3(11.7, 7.1, 3.9);
        amp *= 0.5;
    }
    return sum / 0.875;
}

vec3 noiseGrad(vec3 p, float e) {
    float n0 = noise3(p);
    return vec3(
        noise3(p + vec3(e, 0.0, 0.0)) - n0,
        noise3(p + vec3(0.0, e, 0.0)) - n0,
        noise3(p + vec3(0.0, 0.0, e)) - n0) / e;
}

// Shared flow disturbance. The stream and the body's pulled lobe are both
// displaced by this field, so the grains leave in the direction the mass leans.
vec3 flowVector(vec3 p) {
    vec3 q = p * 0.82 + vec3(0.0, 0.0, uTime * 0.045);
    return vec3(
        noise3(q + vec3(3.1, 7.7, 1.3)) - 0.5,
        noise3(q + vec3(11.4, 2.2, 8.6)) - 0.5,
        noise3(q + vec3(5.8, 9.1, 4.4)) - 0.5);
}

// ---------------------------------------------------------------------------
// Sculpture
// ---------------------------------------------------------------------------

// Three masses, modulated by a 1.05-frequency field. Cones, not noise octaves:
// a cone stays a mass at the reflection scale instead of fragmenting the body
// into a molten ripple. Total authored amplitude is ≈0.10 before the cap.
float massLobes(vec3 d, float t) {
    float drift = t * 0.045;
    vec3 m1 = normalize(rotateZ(vec3(0.86, 0.34, 0.28), drift * 0.6));
    vec3 m2 = normalize(rotateZ(vec3(-0.46, 0.76, -0.30), -drift * 0.4));
    vec3 m3 = normalize(rotateZ(vec3(-0.18, -0.78, 0.55), drift * 0.25));

    // Broad powers: the three masses overlap into one asymmetric body instead
    // of three domes separated by craters.
    float lobes = 0.115 * pow(max(dot(d, m1), 0.0), 1.8)
                + 0.080 * pow(max(dot(d, m2), 0.0), 2.0)
                + 0.055 * pow(max(dot(d, m3), 0.0), 2.2);

    float n = (fbm3(d * 1.05 + vec3(0.0, 0.0, t * 0.012)) - 0.5) * 2.0;
    return lobes * (0.80 + 0.35 * n);
}

// Directional tooling: stretched along the flow axis, so a valley is a long cut
// rather than a ring around a dome.
float creaseSigned(vec3 d, float t) {
    vec3 q = d * 1.90;
    vec3 flowB = rotateZ(FLOW, -axisAngle());
    q -= flowB * dot(q, flowB) * 0.55;
    return noise3(q + vec3(0.0, 0.0, t * 0.014)) * 2.0 - 1.0;
}

// A smooth Gaussian trough along the zero contour, not a step across half the
// body and not a hard-edged ring. The wall slope stays inside the march budget,
// so the groove darkens and catches a lip instead of tearing the silhouette.
float creaseShape(vec3 d, float t) {
    float s = abs(creaseSigned(d, t)) / 0.085;
    return exp(-s * s);
}

float creaseShadow(vec3 d, float t) {
    float s = abs(creaseSigned(d, t)) / 0.120;
    return exp(-s * s);
}

vec3 creaseGradient(vec3 d, float t) {
    float e = 0.008;
    float s0 = creaseShape(d, t);
    return vec3(
        creaseShape(normalize(d + vec3(e, 0.0, 0.0)), t) - s0,
        creaseShape(normalize(d + vec3(0.0, e, 0.0)), t) - s0,
        creaseShape(normalize(d + vec3(0.0, 0.0, e)), t) - s0) / e;
}

float surfaceOffset(vec3 d, float t) {
    float masses = massLobes(d, t);

    // The pulled lobe: influence drags the body toward the contact / flow.
    vec3 pinB = bodyDir(uPinDir);
    vec3 pullDir = normalize(mix(FLOW, pinB, 0.58));
    float pulled = 0.18 * uEnergy * pow(max(dot(d, pullDir), 0.0), 2.0);

    // Ridges travel with the contact normal, not with world space.
    float ang = length(d - pinB);
    float ridgeMask = exp(-ang * ang / 0.55);
    float ridgeWave = 0.62 + 0.38 * sin(ang * 14.0 - t * 1.1);
    float ridge = uDeform * 0.20 * ridgeMask * ridgeWave;

    // Return keeps a directional notch and shoulder from the dispersed state.
    float resA = pow(max(dot(d, normalize(vec3(-0.62, -0.15, 0.77))), 0.0), 1.7);
    float resB = pow(max(dot(d, normalize(vec3(0.24, 0.92, -0.30))), 0.0), 2.4);
    float residual = uResidual * (0.10 * resA - 0.030 * resB);

    // Geometric depth is deliberately shallow. The rest of the 0.085 apparent
    // depth comes from the normal tilt and occlusion in the shader, which keeps
    // the SDF convex and the march honest.
    float creases = -0.028 * creaseShape(d, t);

    float total = masses + pulled + ridge + residual + creases;
    return clamp(total, -MAX_SCULPT_OFFSET, MAX_SCULPT_OFFSET);
}

float grainField(vec3 d, float t) {
    return fbm3(d * 3.1 + vec3(0.0, 0.0, t * 0.035)) * 2.0 - 1.0;
}

float erosionFront(vec3 dirWorld, vec3 d, float t) {
    float lead = smoothstep(0.02, 0.85, -dot(dirWorld, FLOW));
    // Low frequency and a wide threshold: the bite must stay a slope the march
    // can follow, or the silhouette breaks into shards.
    float chunk = smoothstep(0.15, 0.85,
        noise3(d * 3.2 + vec3(t * 0.07, 0.0, t * 0.04)));
    return lead * mix(0.02 / MAX_EROSION, 1.0, chunk);
}

struct MaterialSurface {
    float radius;
    float radialSlope;
    float erosionFront;
};

// For r along a unit world ray, the former core field was
// scale * (MIN_R * (r * k / scale - 1) - off). Its zero is therefore
// scale * (1 + off / MIN_R) / k, shared by the core and the granular skin.
MaterialSurface materialSurface(vec3 dirWorld, float t) {
    if (uCalibrate > 0.5) return MaterialSurface(1.0, 1.0, 0.0);

    float scale = max(bodyScale(t), 1e-3);
    vec3 scaledDir = rotateZ(dirWorld, -axisAngle()) / ellipsoidRadii();
    float k = max(length(scaledDir), 1e-4);
    vec3 d = scaledDir / k;
    float off = surfaceOffset(d, t);
    float grain = clamp(uGrainOpen, 0.0, 1.0);
    if (grain > 0.0) off -= grain * GRAIN_AMPLITUDE * grainField(d, t);

    float front = 0.0;
    if (uDispersion > 0.25) {
        front = erosionFront(dirWorld, d, t);
        off -= MAX_EROSION * front * smoothstep(0.30, 0.85, uDispersion);
    }

    // The largest inward offset is 0.16 + 0.085 + 0.34 < MIN_R.
    // This keeps the radial surface positive without a separate skin clamp.
    return MaterialSurface(scale * (1.0 + off / MIN_R) / k, MIN_R * k, front);
}

float surfaceRadius(vec3 dirWorld, float t) {
    return materialSurface(dirWorld, t).radius;
}

// The radial slope preserves the original distance approximation on each ray.
// It is not a unit-gradient signed distance for the warped ellipsoid.
float coreSDF(vec3 p, float t) {
    float r = length(p);
    vec3 dirWorld = r > 1e-6 ? p / r : vec3(0.0, 0.0, 1.0);
    MaterialSurface surface = materialSurface(dirWorld, t);
    return (r - surface.radius) * surface.radialSlope;
}

// Unwarped radial clearance used by AO taps so ellipsoid aspect ratio does
// not shrink distance along the major axis and over-darken flat areas.
float coreRadialDist(vec3 p, float t) {
    float r = length(p);
    vec3 dirWorld = r > 1e-6 ? p / r : vec3(0.0, 0.0, 1.0);
    return r - materialSurface(dirWorld, t).radius;
}

float coreBoundRadius(float t) {
    if (uCalibrate > 0.5) return 1.52;
    vec3 radii = ellipsoidRadii();
    float major = max(radii.x, max(radii.y, radii.z));
    float maxOffset = MAX_SCULPT_OFFSET + clamp(uGrainOpen, 0.0, 1.0) * GRAIN_AMPLITUDE;
    float outer = max(bodyScale(t), 1e-3) * major * (1.0 + maxOffset / MIN_R);
    return max(1.52, outer + 0.025);
}

float particleReleaseWeight(float stream, float seed, float front) {
    float skinShare = mix(0.82, 0.16, stream);
    // Keep the same seed across the journey. The erosion front slightly
    // advances detachment upstream, and the threshold is a finite blend band.
    float eligibility = seed - skinShare + 0.06 * front * (1.0 - stream);
    return stream * smoothstep(-0.09, 0.09, eligibility);
}

vec3 calcNormal(vec3 p, float t) {
    float h = 0.0016;
    vec3 k0 = vec3( 1.0, -1.0, -1.0);
    vec3 k1 = vec3(-1.0, -1.0,  1.0);
    vec3 k2 = vec3(-1.0,  1.0, -1.0);
    vec3 k3 = vec3( 1.0,  1.0,  1.0);
    vec3 n = k0 * coreSDF(p + k0 * h, t)
           + k1 * coreSDF(p + k1 * h, t)
           + k2 * coreSDF(p + k2 * h, t)
           + k3 * coreSDF(p + k3 * h, t);
    return normalize(n + vec3(1e-6));
}

// Four unwarped radial taps, radii 0.05-0.275, floor 0.20, combined with a
// softened analytic crease shadow so grooves hold depth without crushing flat faces.
float creaseOcclusion(vec3 p, vec3 n, float t) {
    if (uCalibrate > 0.5) return 1.0;

    float occ = 0.0;
    float total = 0.0;
    float w = 1.0;
    for (int i = 0; i < 4; i++) {
        float h = 0.05 + 0.075 * float(i);
        float d = coreRadialDist(p + n * h, t);
        occ += max(h - d, 0.0) * w;
        total += w;
        w *= 0.80;
    }
    occ /= max(total, 1e-4);

    float ao = clamp(1.0 - 4.2 * occ, 0.20, 1.0);
    ao *= mix(1.0, 0.26, creaseShadow(bodyDir(p), t));
    return clamp(ao, 0.20, 1.0);
}

// ---------------------------------------------------------------------------
// Baked studio environment (MAT-REC-004).
//
// The room is a 1024 x 512 equirectangular texture generated in environment.ts
// at startup with a full CPU linear mipmap pyramid: a cool-dark architectural
// dome, a broad elliptical key scrim, a cool-slate shadow fill wall, a soft
// oblique rim sweep, and subtle floor bounce. Alpha is strictly 0 everywhere.
//
// Sampling uses an energy-normalized 3-tier satin lookup across the mip chain.
// ---------------------------------------------------------------------------

// Same direction as the bake's key centre. The particle stage uses it for its
// coarse room term.
const vec3 KEY_C = vec3(-0.55, 0.62, 0.56);

// Equirectangular parameterisation, identical to the bake's:
//     u = atan2(d.z, d.x) / 2π + 0.5,  v = acos(d.y) / π
vec2 dirToEquirect(vec3 d) {
    d = normalize(d);
    return vec2(
        atan(d.z, d.x) / TAU + 0.5,
        acos(clamp(d.y, -1.0, 1.0)) / PI);
}

vec3 envDecode(vec3 encoded) {
    return pow(max(encoded, vec3(0.0)), vec3(uEnvGamma)) * uEnvScale;
}

// One texture fetch at an explicit mip. No warm/alpha injection at idle.
vec3 envTexture(vec3 d, float lod) {
    vec4 tex = textureLod(uEnvTex, dirToEquirect(d), lod);
    return envDecode(tex.rgb);
}

// Energy-normalized 3-tier satin lookup of the baked studio room.
vec3 envLobe(vec3 d, float rough, float broadWeight) {
    vec2 uv = dirToEquirect(d);
    float lodSharp = clamp(rough * 7.2, 0.0, 7.5);
    float lodMid = min(lodSharp + 1.8, 8.5);
    float lodBroad = min(lodSharp + 3.4, 9.0);
    vec3 sharpRgb = envDecode(textureLod(uEnvTex, uv, lodSharp).rgb);
    vec3 midRgb = envDecode(textureLod(uEnvTex, uv, lodMid).rgb);
    vec3 broadRgb = envDecode(textureLod(uEnvTex, uv, lodBroad).rgb);
    vec3 primary = mix(sharpRgb, midRgb, smoothstep(0.18, 0.55, rough) * 0.45);
    return (primary + broadRgb * broadWeight) / (1.0 + broadWeight);
}

// ---------------------------------------------------------------------------
// Tone
// ---------------------------------------------------------------------------

vec3 shoulder(vec3 x) {
    return x / (1.0 + 0.30 * max(x, vec3(0.0)));
}

vec3 acesFilm(vec3 x) {
    x *= 0.95;
    return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

// Exposure is the calibration handle. The environment radiances above are
// authored, not measured; this number places the sphere's histogram inside the
// calibration window (mean 0.055–0.14, bright coverage 2–10 %).
const float TONE_EXPOSURE = 1.20;

vec3 tone(vec3 linearColor) {
    vec3 x = shoulder(max(linearColor, vec3(0.0)) * TONE_EXPOSURE);
    return pow(acesFilm(x), vec3(1.0 / 2.2));
}
