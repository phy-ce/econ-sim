shader_type spatial;
render_mode unshaded, cull_disabled, depth_draw_never, depth_test_disabled, shadows_disabled, fog_disabled;

uniform float road_width = 4.0;
uniform float distance_along = 1.0;
uniform float freight_days = 0.0;
uniform float offset = 0.0;
uniform bool outbound = false;
uniform bool inbound = false;
uniform bool highlighted = false;
uniform bool muted = false;

// Both sides share the same world-space center. NORMAL holds the path tangent.
// Extrude perpendicular to its projection so steep slopes stay legible.
uniform bool maritime;
void vertex() {
    vec4 clip = PROJECTION_MATRIX * MODELVIEW_MATRIX * vec4(VERTEX, 1.);
    vec2 axis = (MODELVIEW_MATRIX * vec4(NORMAL, 0.)).xy;
    vec2 across = vec2(-axis.y,axis.x) / max(length(axis),0.001);
    clip.xy += across * (UV.x * 2. - 1.) * (road_width + 4.) / VIEWPORT_SIZE * clip.w;
    POSITION = clip;
}
float arrow(float u, float v, float phase) {
    float x = fract(u - phase + 0.5) - 0.5;
    float shape = abs(x + abs(v)*0.09);
    return (1.-smoothstep(.023,.041,shape))*(1.-smoothstep(.64,.86,abs(v)));
}
void fragment() {
    float side = UV.x*2.-1.;
    float edge = abs(side)*(road_width+4.)*.5;
    float alpha = 1.-smoothstep(road_width*.5+1.,road_width*.5+2.,edge);
    bool loaded = outbound || inbound;
    float repeats = max(1.,round(distance_along/6.));
    float u = UV.y*repeats;
    vec3 core = highlighted ? vec3(.24,.87,.79) : (loaded ? vec3(.89,.53,.16) : vec3(.8,.72,.54));
    if(maritime && !highlighted) core = loaded ? vec3(.1,.85,1.) : vec3(.35,.74,.91);
    vec3 rim = vec3(.10,.075,.046);
    if (!loaded) alpha *= mix(.16,1.,smoothstep(.16,.23,abs(fract(u*3.)-.5)));
    float phase = freight_days*.15*repeats+offset;
    float mark = 0.;
    if (outbound) mark = arrow(u,inbound ? side*2.-.78 : side,phase);
    if (inbound) mark = max(mark,arrow(-u,outbound ? side*2.+.78 : side,phase));
    core *= .98+.24*side;
    core = mix(core,vec3(1.,1.,.88),mark);
    ALBEDO = mix(core,rim,smoothstep(road_width*.5-.55,road_width*.5+.5,edge));
    ALPHA = alpha*(muted ? .42 : 1.);
}
