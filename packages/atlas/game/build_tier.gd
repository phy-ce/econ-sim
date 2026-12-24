extends OptionButton

const UI = preload("res://time_controls.gd")
var signature := ""

func _ready():
	fit_to_longest_item = false
	clip_text = true
	custom_minimum_size = Vector2(110,32)
	get_popup().add_theme_font_override("font",UI.FONT)

func configure(methods: Array, preferred: String):
	var key := JSON.stringify([TranslationServer.get_locale(),methods])
	if key != signature:
		signature = key
		clear()
		for m in methods:
			var caption := "T%d  ·  %s" % [m.tier,tr(m.name)]
			if m.requires: caption += "  ·  "+tr("%s 연구 필요") % tr(m.requires)
			add_item(caption)
			set_item_metadata(item_count-1,m.id)
			set_item_disabled(item_count-1,m.requires!=null)
	if item_count:
		var index := methods.find_custom(func(m): return m.id == preferred and not m.requires)
		select(maxi(0,index))
	visible = item_count > 0

func method_id() -> String:
	return get_selected_metadata() if selected>=0 and not is_item_disabled(selected) else ""
