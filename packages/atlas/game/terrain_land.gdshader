shader_type spatial;
render_mode specular_disabled;
uniform sampler2D districts : filter_nearest, repeat_disable;
uniform float id_scale;
uniform int kingdoms[16];
uniform int layer_mode;
uniform float shortage[16];
uniform int selected;
uniform vec2 route_ends;
uniform int hovered;
varying vec2 coords;
void vertex() {
    coords = VERTEX.xz / vec2(120.,72.) + 0.5;
}
int district(vec2 p) {
    return int(round(texture(districts,p).r * id_scale));
}
void fragment() {
    vec3 tint = COLOR.rgb;
    int id = district(coords);
    vec2 texel = 1.0/vec2(2400.,1440.);
    vec2 d = clamp(fwidth(coords)*.83,texel,texel*4.);
    float line = 0.;
    if (layer_mode == 2) {
        tint = mix(tint,vec3(dot(tint,vec3(.299,.587,.114))),.55)*.56;
    }
    if (id > 0 && id <= 16) {
        int realm = kingdoms[id-1];
        vec3 flag = realm==1 ? vec3(.15,.66,.39) : (realm==2 ? vec3(.82,.30,.20) : vec3(.14,.51,.79));
        if (layer_mode == 0) tint = mix(tint,flag*(.6+dot(tint,vec3(.2,.35,.15))),.28);
        if (layer_mode == 3) {
            float gap = shortage[id-1];
            vec3 heat = mix(vec3(.34,.38,.35),gap>0. ? vec3(.92,.09,.04) : vec3(.025,.28,.91),sqrt(abs(gap)));
            tint = mix(tint,heat,.82);
        }
        bool national = false;
        for(int i=0;i<4;i++){
            vec2 shift = i<2 ? vec2(i==0 ? d.x : -d.x,0.) : vec2(0.,i==2 ? d.y : -d.y);
            int other = district(coords+shift);
            if(other>0 && other<=16 && other!=id){
                line = 1.;
                national = national || kingdoms[other-1]!=realm;
            }
        }
        if (layer_mode==0) {
            for (int j=0;j<4;j++) {
                vec2 dir = j<2 ? vec2(j==0?1.:-1.,0.) : vec2(0.,j==2?1.:-1.);
                int neighbor = district(coords+dir*d*2.6);
                if (neighbor>0 && neighbor<=16 && kingdoms[neighbor-1]!=realm) national=true;
            }
            if (national) tint = mix(tint,vec3(.047,.058,.064),.88);
        }
        bool endpoint = float(id)==route_ends.x || float(id)==route_ends.y;
        bool focus = endpoint || id==selected || id==hovered;
        vec3 route_color = float(id)==route_ends.x ? vec3(.98,.12,.10) : vec3(.07,.38,1.);
        if (endpoint) tint = mix(tint,route_color,.58);
        else if (focus) tint = mix(tint,vec3(1.,.82,.36),id==selected ? .32 : .16);
        if (line>0.) {
            if (national && layer_mode==0) tint = vec3(1.,.85,.49);
            tint = mix(tint,endpoint ? route_color+.26 : vec3(.99,.94,.74),focus ? .86 : .36);
            EMISSION = vec3(.14,.13,.105);
        }
    }
    ALBEDO = tint;
    ROUGHNESS = 1.;
}
