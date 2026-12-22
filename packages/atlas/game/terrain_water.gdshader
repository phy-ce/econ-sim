shader_type spatial;
render_mode unshaded, cull_disabled;

varying vec2 pos;
varying float depth;
void vertex(){
    pos = VERTEX.xz;
    depth = UV.x;
}
float hash(vec2 p) {
    vec3 q = fract(p.xyx * vec3(.1031,.1030,.0973));
    q += dot(q,q.yzx+33.33);
    return fract((q.x+q.y)*q.z);
}
float noise(vec2 p){
    vec2 a=floor(p), b=fract(p);
    b=b*b*(3.-2.*b);
    return mix(mix(hash(a),hash(a+vec2(1,0)),b.x),mix(hash(a+vec2(0,1)),hash(a+1.),b.x),b.y);
}
void fragment(){
    float t=TIME*.38;
    vec2 footprint = fwidth(pos);
    float fine = 1.0-smoothstep(.35,1.35,max(footprint.x*2.,footprint.y*9.));
    float wave=mix(noise(pos*vec2(.52,1.6)+t*.45),
        noise(pos*vec2(1.3,5.)+vec2(t,t))*.6+noise(pos*vec2(2.,9.)-t)*.4,fine);
    float d=max(0.,depth+.14*(wave-.5));
    // Maintain the same wave field and contrast across the continental shelf.
    float swell = noise(pos*vec2(.29,.84)+vec2(.14,-.3)*t)-.5;
    vec3 sea=mix(vec3(.31,.63,.63),vec3(.12,.405,.49),smoothstep(0.,1.65,d));
    sea=mix(sea,vec3(.085,.265,.37),smoothstep(.5,5.8,d));
    float foam=(1.-smoothstep(.025,.16,d))*smoothstep(.25,.65,wave);
    float crest=smoothstep(.76,.97,wave)*mix(.10,.78,fine);
    ALBEDO=sea+vec3(.05,.08,.1)*(wave-.5)+vec3(.045,.066,.08)*swell+vec3(.85,.94,.91)*(.32*foam+.32*crest);
}
