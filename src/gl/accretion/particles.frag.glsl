
in vec4 vGrain;
in vec2 vTangent;
in float vAspect;
out vec4 outColor;

void main() {
    vec2 centred = (gl_PointCoord-0.5)*2.0;
    vec2 q = vec2(dot(centred,vTangent), dot(centred,vec2(-vTangent.y,vTangent.x)));
    float width = length(q*vec2(0.93,vAspect));
    float shade = 1.0-smoothstep(0.14,0.99,width);
    float alpha = vGrain.a * shade;
    outColor = vec4(vGrain.rgb*alpha,alpha);
}
