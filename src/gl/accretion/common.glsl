
const vec3 MIN_P = vec3(-1.25, -1.04, -0.68);
const vec3 MAX_P = vec3( 1.25,  1.04,  0.68);
const vec3 KEY = normalize(vec3(0.57, 0.74, 0.35));
const vec3 SILVER = vec3(0.95, 0.98, 1.0);
const float FIELD_RANGE = 6.0;
const vec3 GROUND = vec3(8.0, 9.0, 9.0) / 255.0;

float hash(vec3 p) {
    p = fract(p * vec3(0.1031, 0.1030, 0.0973));
    p += dot(p, p.yxz + 33.33);
    return fract((p.x + p.y) * p.z);
}

float noise3(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
        mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x),
            mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
        mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
            mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}

float windowed(float x, float a, float b, float feather) {
    return smoothstep(a, a + feather, x) * (1.0 - smoothstep(b - feather, b, x));
}

float lobe(float q) {
    return exp2(-2.6 * q * q);
}

vec2 materialAt(sampler3D tex, vec3 p) {
    vec3 u = (p - MIN_P) / (MAX_P - MIN_P);
    vec2 encoded = texture(tex, u).rg;
    return vec2(FIELD_RANGE * encoded.r * encoded.r, encoded.g);
}

float densityAt(sampler3D tex, vec3 p) {
    return materialAt(tex,p).r;
}

float extinction(float rho) {
    return 1.55*rho + 22.0*smoothstep(0.54,1.53,rho);
}

float volumeShare(float rho) {
    return 1.0 - 0.34*(1.0-smoothstep(0.14,1.0,rho));
}

float lightTransmission(float nearRho, float midRho, float farRho) {
    return exp(-(0.027*extinction(nearRho) + 0.077*extinction(midRho) + 0.12*extinction(farRho)));
}

vec3 outwardGradient(sampler3D tex, vec3 p) {
    const float H = 0.0105;
    const vec3 X = vec3(H,0,0), Y = vec3(0,H,0), Z = vec3(0,0,H);
    return vec3(
        densityAt(tex,p-X) - densityAt(tex,p+X),
        densityAt(tex,p-Y) - densityAt(tex,p+Y),
        densityAt(tex,p-Z) - densityAt(tex,p+Z));
}

float ridgeLight(vec3 gradient) {
    const vec3 HALF_KEY = normalize(vec3(0.57, 0.74, 1.35));
    vec3 normal = gradient / max(length(gradient),0.073);
    float keyFace = max(0.0,dot(normal,KEY));
    float frontFace = max(0.0,normal.z);
    float silver = pow(max(0.0,dot(normal,HALF_KEY)),23.0);
    float facingKey = smoothstep(0.035,0.27,keyFace);
    float grazing = pow(1.0-abs(normal.z),3.0)*keyFace;
    return 0.167*keyFace + facingKey*1.12*silver + 0.10*grazing + 0.012*frontFace;
}

vec3 displayColor(vec3 linearLight) {
    return sqrt(max(linearLight, vec3(0.0)) / (1.0 + max(linearLight, vec3(0.0))));
}
