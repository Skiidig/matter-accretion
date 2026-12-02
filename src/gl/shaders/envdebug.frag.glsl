#version 300 es
precision highp float;

// Development-only view of the baked studio environment (MAT-REC-004).
//
// Draws the equirectangular bake, letterboxed to its 2:1 aspect, through the
// same shoulder + ACES + gamma curve the material uses, to verify smooth
// directional scrims, cool-slate fill, and zero hard edges or warm spots.
// It is never reachable from the experience UI.
//
// The tone curve is duplicated from materialCommon.glsl rather than included:
// this program must not pull in the SDF, noise fields or the material uniforms.
// If TONE_EXPOSURE changes there, change it here too.

uniform sampler2D uEnvTex;
uniform vec2 uResolution;
uniform float uEnvScale;
uniform float uEnvGamma;

out vec4 outColor;

vec3 shoulder(vec3 x) {
    return x / (1.0 + 0.30 * max(x, vec3(0.0)));
}

vec3 acesFilm(vec3 x) {
    x *= 0.95;
    return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

const float TONE_EXPOSURE = 1.20;

vec3 tone(vec3 linearColor) {
    vec3 x = shoulder(max(linearColor, vec3(0.0)) * TONE_EXPOSURE);
    return pow(acesFilm(x), vec3(1.0 / 2.2));
}

void main() {
    // Letterbox the 2:1 equirect into whatever the canvas is.
    vec2 imageSize = vec2(uResolution.x, uResolution.x * 0.5);
    if (imageSize.y > uResolution.y) {
        imageSize = vec2(uResolution.y * 2.0, uResolution.y);
    }
    vec2 origin = (uResolution - imageSize) * 0.5;
    vec2 p = (gl_FragCoord.xy - origin) / imageSize;

    if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0) {
        outColor = vec4(0.0, 0.0, 0.0, 1.0);
        return;
    }

    // Texture row 0 is v = 0 (the up pole); the framebuffer is y-up, so flip.
    vec2 uv = vec2(p.x, 1.0 - p.y);
    vec4 env = textureLod(uEnvTex, uv, 0.0);
    vec3 linearColor = pow(max(env.rgb, vec3(0.0)), vec3(uEnvGamma)) * uEnvScale;
    outColor = vec4(tone(linearColor), 1.0);
}
