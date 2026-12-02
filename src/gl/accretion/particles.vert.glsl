
layout(location=0) in vec4 aGrain;
uniform sampler3D uField;
uniform vec2 uFilm;
uniform vec2 uFrameOffset;
uniform int uMode;
uniform float uTime;
out vec4 vGrain;
out vec2 vTangent;
out float vAspect;

void main() {
    vec3 p = mix(MIN_P, MAX_P, aGrain.xyz);
    vec2 material = materialAt(uField, p);
    float rho = material.r * uDensity;
    float strand = material.g * smoothstep(0.018,0.123,rho);
    vec3 grad = outwardGradient(uField,p) * uDensity;
    float nearLight = densityAt(uField,p+KEY*0.028) * uDensity;
    float midLight = densityAt(uField,p+KEY*0.10) * uDensity;
    float farLight = densityAt(uField,p+KEY*0.22) * uDensity;
    float direct = lightTransmission(nearLight,midLight,farLight);
    float dense = smoothstep(0.055,0.95,rho);

    vec3 moving = fieldForward(p,uTime);
    vec3 rayStart = vec3(moving.xy,MAX_P.z);
    vec3 restRayStart = fieldInverse(rayStart,uTime);
    // Map the ray through a few world-space anchors. A nearer intermediate
    // anchor keeps the two linear segments aligned when the stack spreads.
    bool bentRay = uDispersion > 0.0 || uPointer.w > 0.0;
    vec3 restRayMid = bentRay ? fieldInverse(mix(moving,rayStart,0.5),uTime) : mix(p,restRayStart,0.5);
    const int COVER_STEPS = 10;
    float stepZ = (MAX_P.z-moving.z)/float(COVER_STEPS);
    float cover = 0.0;
    for (int i = 0; i < COVER_STEPS; ++i) {
        float laneStep = (float(i)+0.5)/float(COVER_STEPS);
        vec3 q = bentRay
            ? (i < COVER_STEPS/2 ? mix(p,restRayMid,2.0*laneStep) : mix(restRayMid,restRayStart,2.0*laneStep-1.0))
            : mix(p,restRayStart,laneStep);
        float layer = densityAt(uField,q) * uDensity;
        cover += poseExtinction(layer) * (uMode == 2 ? poseVolumeShare(layer) : 1.0);
    }
    float transmission = exp(-cover*max(stepZ,0.0));
    float depthFade = mix(0.58,1.0,smoothstep(-0.40,0.40,moving.z));
    float interfaceGrain = smoothstep(0.038,0.20,length(grad))
        * (1.0-smoothstep(0.64,1.35,rho));
    float lit = 0.034 + direct*(0.15 + 0.15*dense + 0.23*strand
        + 0.47*ridgeLight(grad) + 0.089*interfaceGrain);
    lit *= mix(0.80,1.19,smoothstep(0.07,0.92,aGrain.w));
    float tail = smoothstep(0.002,0.048,rho);
    float alpha = (mix(0.31,0.64,dense) + 0.07*strand)*tail*depthFade
        * mix(0.035,1.0,transmission);
    if (uMode == 2) {
        alpha *= mix(0.79,0.34,dense) + 0.63*strand + 0.16*interfaceGrain;
        lit *= 1.12;
    }
    if (uDispersion > 0.0) {
        float filament = dispersedStrand(p);
        float freeGrain = (0.29+0.30*filament+0.20*strand)*tail*depthFade*transmission;
        alpha = mix(alpha,freeGrain,uDispersion);
        lit = mix(lit,0.21+0.31*filament+0.12*strand,uDispersion);
    }
    float diameter = mix(1.62,3.08,pow(aGrain.w,4.7))*mix(0.90,1.08,dense)*(1.0+0.08*uDispersion);
    vec3 color = displayColor(SILVER*lit*depthFade);
    color = mix(color,color*AMBER/AMBER.r,0.39*influenceSignal(moving));
    vGrain = vec4(color,clamp(alpha,0.0,0.95));
    vTangent = normalize(vec2(grad.y,grad.x)+vec2(0.0001,0.0));
    vAspect = mix(1.20,1.85,strand*smoothstep(0.025,0.14,length(grad.xy)));
    gl_Position = vec4(moving.xy/uFilm+uFrameOffset,-moving.z,1.0);
    gl_PointSize = diameter;
}
