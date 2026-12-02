#version 300 es
precision highp float;

in vec3  vColor;
in float vAlpha;
in float vGlint;
in float vSoft;

out vec4 outColor;

void main() {
    vec2 q = gl_PointCoord * 2.0 - 1.0;
    float r2 = dot(q, q);
    if (r2 > 1.0) discard;

    // Dust, not a bead: no hard circular silhouette. A grain still carries a
    // base brightness (a 1 px speck has no visible "edge" to glint from) plus a
    // stronger grazing catch around its rim.
    float z = sqrt(max(1.0 - r2, 0.0));
    float fresnel = 1.0 - z;
    float brightness = vGlint * (0.45 + 0.55 * pow(fresnel, 3.0));

    float edge = 1.0 - smoothstep(0.22, 1.0, r2);
    edge *= mix(0.75, 1.0, vSoft);

    vec3 color = vColor * (0.76 + 0.55 * brightness);
    color += vec3(0.84, 0.86, 0.88) * brightness * 0.14;

    float a = vAlpha * edge;
    outColor = vec4(color * a, a);
}
