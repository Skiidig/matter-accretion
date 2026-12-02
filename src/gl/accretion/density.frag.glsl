
in vec2 vUv;
out vec4 outColor;
uniform float uSlice;
uniform int uComposition;

// Thin across y, broad across z. Varying the y offset with depth folds each sheet.
float ribbon(float y, float z, float width, float depth) {
    return lobe(y / width) * lobe(z / depth);
}

// The relief follows a folded sheet coordinate. Features are longer along the
// flow than across it, with independent phase on each sheet.
float laminaRelief(float x, float z, vec3 seed) {
    float crossFlow = z - 0.47*x + 0.045*sin(8.4*x + seed.x);
    float bend = noise3(vec3(3.8*x, 8.0*z, seed.y));
    vec3 grainSpace = vec3(5.2*x, 26.0*crossFlow + 1.7*bend, seed.z + 3.1*z);
    float bands = 1.0 - abs(2.0*noise3(grainSpace) - 1.0);
    float fine = noise3(grainSpace * vec3(2.8, 2.0, 1.9)) - 0.5;
    return 0.058*(bands*bands*bands - 0.36) + 0.021*fine;
}

float compressedRibbon(float y, float z, float width, float depth) {
    float across = y / width;
    float q = across*across;
    return exp2(-2.6*q*(0.60 + 0.40*q)) * lobe(z / depth);
}

void main() {
    vec3 p = mix(MIN_P, MAX_P, vec3(vUv, uSlice));
    vec3 seed = vec3(13.17, 7.9, 18.5);
    float x = p.x, y = p.y, z = p.z;
    float large = noise3(p * vec3(5.0, 6.0, 5.0) + seed) - 0.5;
    float shear = noise3(p * vec3(9.0, 16.0, 12.0) - seed) - 0.5;
    float grain = noise3(p * vec3(27.0, 46.0, 39.0) + seed) - 0.5;
    float micro = noise3(p * vec3(63.0, 78.0, 71.0) - seed) - 0.5;
    float tangle = noise3(vec3(x*11.0 - y*7.0, y*15.0 - 9.0*x, z*18.0) + seed) - 0.5;
    float torn = large * 0.15 + shear * 0.075 + tangle*0.058 + grain * 0.035 + micro * 0.019;

    float primaryZ = z - (0.035 + 0.16*x + 0.11*sin(3.7*x+0.5));
    float backZ = z + 0.25 + 0.14*sin(3.1*x - 0.6);
    float frontZ = z - 0.28 + 0.13*sin(4.3*x);
    float lean = uComposition == 2 ? 0.17 : 0.0;
    float mainY = 0.19 - 0.86*(x-0.24)*(x-0.24)
        - 0.066*sin(5.5*x+0.25) - 0.018*sin(22.0*x+3.0*z) - 0.012*sin(35.0*x-11.0*z) - 0.27*smoothstep(0.32,0.77,x)
        + 0.57*primaryZ + 0.113*sin(9.5*primaryZ+4.0*x);
    float lowerY = -0.36 + 0.32*x - 0.15*x*x + 0.15*sin(3.6*x+0.1)
        - 0.46*frontZ - 0.090*sin(11.5*frontZ - x*3.3
            + 0.34*sin(13.7*x+4.4*frontZ));
    float rearY = 0.195 + 0.13*sin(4.1*x-0.1) - 0.39*x*x
        + 0.32*backZ + 0.095*sin(9.0*backZ+5.7*x) + lean*(0.5-x);

    float ridge = windowed(x,-0.79,0.79,0.28) * (0.78 + 0.46*smoothstep(-0.4,0.34,x));
    float lower = windowed(x,-0.67,0.74,0.31);
    float rear = windowed(x,-0.9,0.72,0.3);

    float coarseRelief = large*0.098 + shear*0.043 + tangle*0.026 + grain*0.016;
    float mainRelief = coarseRelief + laminaRelief(x, primaryZ, seed);
    float lowerRelief = coarseRelief*0.91 + 0.64*laminaRelief(x, -frontZ, seed.yzx);
    float rearRelief = coarseRelief*0.82 + laminaRelief(x, backZ, seed.zxy);
    float rho = ridge * (3.68*compressedRibbon(y-mainY-mainRelief,primaryZ,0.042,0.34)
        + 1.52*compressedRibbon(y-mainY+0.065-mainRelief*1.2,primaryZ+0.03,0.034,0.33)
        + 1.19*compressedRibbon(y-mainY+0.167-mainRelief*1.5,primaryZ+0.07,0.042,0.24));
    rho += lower * (2.46*compressedRibbon(y-lowerY+lowerRelief,frontZ,0.054,0.29)
        + 0.79*compressedRibbon(y-lowerY+0.079+lowerRelief*1.2,frontZ+0.065,0.036,0.24));
    rho += rear * 1.68*compressedRibbon(y-rearY+rearRelief,backZ,0.051,0.28);

    vec3 cavity = (p - vec3(-0.22,-0.016,0.13)) / vec3(0.37,0.133,0.30);
    cavity.y -= 0.43*cavity.x;
    rho *= 1.0 - 0.99*lobe(length(cavity + large*0.32));

    // Thin strands are added to the same density as the surrounding material.
    // Their local mass fraction is retained in G for density-weighted sampling.
    float strands = 0.0;
    // The same field extends into several asymmetrical currents around the void.
    float upperY = 0.71 - 0.47*(x+0.59)*(x+0.59)
        - 0.17*sin(2.5*(x+0.58)) - 0.13*smoothstep(0.23,0.65,x)
        + lean + 0.18*z + 0.046*sin(8.5*x+5.0*z);
    float upperZ = z + 0.13 + 0.18*sin(3.9*x+0.2);
    float upper = windowed(x,-1.14,0.69,0.23);
    float upperThreads = 0.31 + 0.69*smoothstep(0.20,0.64,0.5+large+0.23*sin(5.7*x));
    float upperSplit = 0.023*sin(6.1*x + 0.9) + 0.012*sin(15.6*x + 4.0*z);
    float upperCross = y-upperY+torn*0.31;
    rho += upper * (0.119*ribbon(y-upperY-0.042+torn,upperZ+0.04,0.113,0.32)
        + 0.066*ribbon(y-upperY+0.077+torn,upperZ-0.02,0.079,0.28));
    strands += upper * (
        0.39*upperThreads*ribbon(upperCross+upperSplit,upperZ,0.015,0.16)
        + 0.31*ribbon(upperCross+0.057-0.8*upperSplit,upperZ-0.064,0.014,0.145)
        + 0.15*ribbon(upperCross+0.105+0.45*upperSplit,upperZ-0.112,0.013,0.128));

    float leftX = -0.87 + 0.66*(y-0.40)*(y-0.40) - 0.10*sin(5.8*y) + 0.21*z;
    float leftZ = z - 0.13 - 0.17*sin(4.8*y + 1.3);
    float leftFlow = 1.0 - 0.74*lobe((y-0.43)/0.21);
    float leftWindow = windowed(y,-0.40,0.91,0.34)*leftFlow;
    float leftCross = x-leftX+torn*0.35;
    rho += leftWindow * 0.145*ribbon(x-leftX-0.037+torn,leftZ,0.097,0.34);
    strands += leftWindow * (
        0.39*ribbon(leftCross+0.017*sin(11.0*y),leftZ,0.019,0.19)
        + 0.24*ribbon(leftCross+0.052+0.022*sin(6.8*y),leftZ+0.093,0.014,0.16));

    float rightX = 0.83 - 1.85*(y+0.28)*(y+0.28) + 0.027*sin(11.0*y)
        + 0.30*z - lean*0.31;
    float rightZ = z + 0.15 + 0.29*sin(3.5*y+0.6);
    float rightWindow = windowed(y,-0.79,0.22,0.27);
    float rightCross = x-rightX+torn*0.27;
    float rightSplit = 0.013*sin(16.0*y-0.6) + 0.013*sin(7.6*y+1.2);
    rho += rightWindow * 0.145*ribbon(x-rightX+0.027+torn,rightZ-0.05,0.085,0.33);
    strands += rightWindow * (
        0.44*ribbon(rightCross+rightSplit,rightZ,0.016,0.18)
        + 0.28*ribbon(rightCross-0.054-rightSplit,rightZ+0.044,0.014,0.15)
        + 0.17*ribbon(rightCross+0.065+0.6*rightSplit,rightZ-0.086,0.014,0.15));

    float tailX = -0.21 - 0.69*(y+0.39) + 1.03*(y+0.39)*(y+0.39)
        + 0.055*sin(10.3*y) + 0.35*z + lean*0.37;
    float tailZ = z - 0.11 + 0.25*sin(3.2*y);
    float tail = windowed(y,-1.0,-0.13,0.28);
    float tailCross = x-tailX+torn*0.36;
    float tailSplit = 0.024*sin(10.1*y+1.5);
    rho += tail * (0.15*ribbon(x-tailX+0.046+torn,tailZ,0.105,0.32)
        + 0.053*ribbon(x-tailX+0.17+torn*1.5,tailZ+0.14,0.13,0.36));
    strands += tail * (
        0.44*ribbon(tailCross+tailSplit,tailZ,0.022,0.18)
        + 0.30*ribbon(tailCross+0.097-tailSplit,tailZ+0.087,0.017,0.19)
        + 0.17*ribbon(tailCross+0.158+0.6*tailSplit,tailZ+0.122,0.014,0.17));
    rho += strands;
    float strandFraction = strands/max(rho,0.00001);

    float threads = noise3(vec3(x*8.0,y*26.0,z*23.0) + seed + large*1.1);
    float compact = smoothstep(0.18, 1.5, rho);
    float envelopeGrain = (0.45 + 1.04*threads) * (0.83 + 0.47*grain + 0.33*micro);
    float packedGrain = 0.96 + 0.20*grain + 0.17*micro;
    rho *= mix(envelopeGrain, packedGrain, compact);
    rho *= windowed(y,-1.04,1.04,0.15);
    rho *= windowed(z,-0.68,0.68,0.13);
    outColor = vec4(sqrt(clamp(rho / FIELD_RANGE, 0.0, 1.0)), strandFraction, 0.0, 1.0);
}
