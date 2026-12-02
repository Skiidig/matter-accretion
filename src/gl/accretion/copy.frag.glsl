
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uImage;
void main() {
    outColor = texture(uImage, vUv);
}
