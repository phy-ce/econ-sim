shader_type canvas_item;
uniform sampler2D areas : filter_nearest, repeat_disable;
uniform int mode;
uniform int realms[10];
uniform float region_scale = 8.5;
uniform float chosen;
uniform float hover;
uniform vec2 step_uv;
float area(vec2 p) {
	return floor(texture(areas,p).r*region_scale+0.5);
}
void fragment(){
	vec3 c=texture(TEXTURE,UV).rgb;
	float a=area(UV);
	if(a==0.0){
		vec2 p=UV*vec2(2400.,1440.);
		float waves=sin(p.y*0.7+TIME+sin(p.x*.053+TIME))*sin(p.x*.09+p.y*.34-TIME*.7);
		c+=smoothstep(.83,1.,waves)*.065;
	}else if(a<=10.){
		float lum=dot(c,vec3(.299,.587,.114));
		if(mode==1){
			int realm=realms[int(a)-1];
			vec3 tint=realm==3?vec3(.14,.51,.79):(realm==1?vec3(.15,.66,.39):vec3(.82,.30,.20));
			c=mix(c,tint*(.55+lum),.64);
		}
		if(mode==2){c=mix(c,vec3(lum),.53)*.65;}
		bool edge=a!=area(UV+vec2(step_uv.x,0.))||a!=area(UV-vec2(step_uv.x,0.))||
			a!=area(UV+vec2(0.,step_uv.y))||a!=area(UV-vec2(0.,step_uv.y));
		if(a==chosen||a==hover||mode==1){
			if(a==chosen||a==hover){c=mix(c,vec3(1.,.82,.36),a==chosen?.25:.105);}
			if(edge){c=mix(c,vec3(1.,.91,.60),a==chosen?1.:.68);}
		}
	}
	COLOR=vec4(c,1.);
}
