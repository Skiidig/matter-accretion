
in vec2 vUv;
out vec4 outColor;
uniform sampler3D uField;
uniform vec2 uFilm;
uniform vec2 uFrameOffset;
uniform vec2 uRaster;
uniform int uMode;
uniform float uTime;
const int STEPS = 56;
const float DZ = 1.36 / float(STEPS);

float sampleDensity(vec3 p) {
    return densityAt(uField, p) * uDensity;
}

void main() {
    vec2 xy = (vUv * 2.0 - 1.0 - uFrameOffset) * uFilm;
    vec2 bound = MAX_P.xy - 0.001 + vec2(0.79,0.24)*uDispersion;
    if (any(greaterThan(abs(xy), bound))) {
        outColor = vec4(GROUND, 1.0);
        return;
    }
    // Screen-stable sample offsets reduce slicing without injecting animated noise.
    float dither = hash(vec3(floor(vUv*uRaster), 9.0));
    vec3 p = vec3(xy, MAX_P.z - DZ*(0.38 + dither*0.24));
    float trans = 1.0;
    float radiance = 0.0;
    float activeRadiance = 0.0;
    for (int i = 0; i < STEPS; ++i, p.z -= DZ) {
        vec3 q = fieldInverse(p,uTime);
        float rho = sampleDensity(q);
        if (rho < 0.003) continue;
        float opticalDensity = poseExtinction(rho);
        if (rho > 0.25) {
            // Integrate the dense segment at two quarter-step taps. Shade
            // near its optical centroid so thin folds stay stable across steps.
            float refine = smoothstep(0.25,0.49,rho);
            vec3 quarter = vec3(0,0,0.25*DZ);
            float front = poseExtinction(sampleDensity(q+quarter));
            float back = poseExtinction(sampleDensity(q-quarter));
            q += quarter*(refine*(front-back)/max(front+back,0.001));
            rho = sampleDensity(q);
            opticalDensity = mix(opticalDensity,0.5*(front+back),refine);
        }
        float nearLight = sampleDensity(q + KEY*0.028);
        float midLight = sampleDensity(q + KEY*0.10);
        float farLight = sampleDensity(q + KEY*0.22);
        float direct = lightTransmission(nearLight, midLight, farLight);
        float packed = smoothstep(0.25,1.1,rho);
        float depth = mix(0.61,1.0,smoothstep(-0.43,0.42,p.z));
        float scattering = 0.003 + 0.068*direct;
        if (packed > 0.0) {
            vec3 grad = outwardGradient(uField,q) * uDensity;
            float viewingFace = max(0.0,grad.z/max(length(grad),0.09));
            float graphite = 0.010 + 0.037*viewingFace;
            float material = graphite + direct*ridgeLight(grad);
            scattering = mix(scattering,material,packed);
        }
        float filament = uDispersion > 0.0 ? dispersedStrand(q) : 1.0;
        float airborne = (0.075+0.13*filament)*mix(0.62,1.0,direct)*depth;
        scattering = mix(scattering*depth,airborne,uDispersion);
        opticalDensity *= mix(1.0,filament,uDispersion);
        float retained = uMode == 2 ? poseVolumeShare(rho) : 1.0;
        float opacity = 1.0-exp(-opticalDensity*retained*DZ);
        float contribution = trans * opacity * scattering;
        radiance += contribution;
        activeRadiance += contribution*influenceSignal(p);
        trans *= 1.0-opacity;
        if (trans < 0.012) break;
    }
    vec3 display = displayColor(SILVER*radiance*1.70);
    float signal = 0.39*activeRadiance/max(radiance,0.01);
    display = mix(display,display*AMBER/AMBER.r,signal);
    outColor = vec4(mix(GROUND, display, smoothstep(0.0,0.034,1.0-trans)), 1.0);
}
