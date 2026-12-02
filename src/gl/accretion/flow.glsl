
// A curved stream coordinate lets displacement follow a lane rather than
// translating the entire composition. Off-lane coordinates stay invariant.
float flowWave(float phase, float shift) {
    return sin(phase-shift) - sin(phase);
}

float streamCurve(float x, float z) {
    return 0.13*sin(2.8*x+1.7*z) - 0.25*x + 0.085*x*z;
}

vec2 laneMotion(float lane, float z, float t) {
    float mobile = mix(0.30,1.0,smoothstep(0.17,0.66,abs(lane+0.08)));
    float phase = 4.4*lane-2.35*z;
    float shift = mobile*(0.061*flowWave(phase,0.28*t)
        + 0.023*flowWave(8.2*lane+5.1*z+0.8,0.43*t));
    float stretch = 1.0 + mobile*0.039*flowWave(3.2*lane+3.8*z,0.197*t);
    return vec2(shift,stretch);
}

float depthDrift(vec2 xy, float t) {
    return 0.019*flowWave(3.1*xy.x+2.5*xy.y,0.23*t)
        + 0.008*flowWave(7.2*xy.x-5.0*xy.y,0.37*t);
}

vec3 movingFromRest(vec3 p, float t) {
    float lane = p.y-streamCurve(p.x,p.z);
    vec2 motion = laneMotion(lane,p.z,t);
    p.x = p.x*motion.y+motion.x;
    p.y = lane+streamCurve(p.x,p.z);
    p.z += depthDrift(p.xy,t);
    return p;
}

vec3 restFromMoving(vec3 p, float t) {
    p.z -= depthDrift(p.xy,t);
    float lane = p.y-streamCurve(p.x,p.z);
    vec2 motion = laneMotion(lane,p.z,t);
    p.x = (p.x-motion.x)/motion.y;
    p.y = lane+streamCurve(p.x,p.z);
    return p;
}


uniform vec4 uPointer; // xyz in camera-aligned world space, w normalized displacement
uniform vec2 uDirection;
uniform float uEnergy;
uniform float uDispersion;
uniform float uDensity;
uniform float uForceRadius;
const float FORCE_DEPTH = 0.46;
const vec3 AMBER = vec3(198.0,164.0,119.0) / 255.0;

float influenceMask(vec3 p) {
    vec3 local = (p-uPointer.xyz)/vec3(uForceRadius,uForceRadius,FORCE_DEPTH);
    float edge = max(0.0,1.0-dot(local,local));
    return edge*edge;
}

// One-dimensional bounded push along the drag axis. The perpendicular and
// depth coordinates are invariant, so the inverse is a monotone scalar solve.
vec3 forceForward(vec3 p) {
    if (uPointer.w == 0.0) return p;
    p.xy += uDirection*(uForceRadius*uPointer.w*influenceMask(p));
    return p;
}

vec3 forceInverse(vec3 p) {
    if (uPointer.w == 0.0) return p;
    vec3 local = (p-uPointer.xyz)/vec3(uForceRadius,uForceRadius,FORCE_DEPTH);
    float remaining = 1.0-dot(local,local);
    if (remaining <= 0.0) return p;
    float moved = dot(local.xy,uDirection);
    float span = remaining+moved*moved;
    float original = moved;
    for (int i=0; i<3; ++i) {
        float edge = max(0.0,span-original*original);
        float residual = original+uPointer.w*edge*edge-moved;
        original -= residual/max(0.3,1.0-4.0*uPointer.w*original*edge);
    }
    p.xy += uDirection*(uForceRadius*(original-moved));
    return p;
}

// Open the folded stack in different directions at different depths.
vec3 spreadForward(vec3 p, float d) {
    p.y = p.y*(1.0-0.09*d) + d*(-0.14*sin(3.9*p.x+1.4*p.z)+0.20*p.z);
    p.x = p.x*(1.0+0.24*d) + d*(0.56*sin(2.6*p.y+3.25*p.z)+0.11*p.y);
    return p;
}

vec3 spreadInverse(vec3 p, float d) {
    p.x = (p.x-d*(0.56*sin(2.6*p.y+3.25*p.z)+0.11*p.y))/(1.0+0.24*d);
    p.y = (p.y-d*(-0.14*sin(3.9*p.x+1.4*p.z)+0.20*p.z))/(1.0-0.09*d);
    return p;
}

vec3 fieldForward(vec3 p, float t) {
    if (t != 0.0) p = movingFromRest(p,t);
    if (uDispersion > 0.0) p = spreadForward(p,uDispersion);
    return forceForward(p);
}

vec3 fieldInverse(vec3 p, float t) {
    p = forceInverse(p);
    if (uDispersion > 0.0) p = spreadInverse(p,uDispersion);
    return t == 0.0 ? p : restFromMoving(p,t);
}

float dispersedStrand(vec3 p) {
    float lane = p.y-streamCurve(p.x,p.z);
    float phase = 19.0*lane+9.0*p.z+0.62*sin(5.0*p.x-2.0*p.z);
    return 0.30+0.70*smoothstep(-0.54,0.87,sin(phase));
}

float poseExtinction(float rho) {
    return mix(extinction(rho),0.71*rho,uDispersion*(2.0-uDispersion));
}

float poseVolumeShare(float rho) {
    return mix(volumeShare(rho),0.52,uDispersion);
}

float influenceSignal(vec3 p) {
    if (uEnergy == 0.0) return 0.0;
    return uEnergy*smoothstep(0.22,0.78,influenceMask(p));
}
