extends VBoxContainer

signal visit(region: int, facility: int)
const Art = preload("res://visuals.gd")
const UI = preload("res://time_controls.gd")
var realm := OptionButton.new()
var rows := VBoxContainer.new()
var empty := Label.new()
var entries := []

func _ready():
	add_child(realm)
	realm.custom_minimum_size.y = 32
	realm.get_popup().add_theme_font_override("font",UI.FONT)
	realm.item_selected.connect(func(_index): render())
	add_child(rows)
	add_child(empty)
	empty.text = "저택·금융가 0곳"
	Art.empty_state(empty)

func update_view(history: Dictionary):
	if realm.item_count == 0:
		for item in history.realms:
			realm.add_item(item.name,int(item.id))
			if item.id == history.home: realm.select(realm.item_count-1)
	for i in history.realms.size():
		var title: String = history.realms[i].name
		if TranslationServer.get_locale() == "en": title = tr(title.trim_suffix(" 왕국"))
		if realm.get_item_text(i) != title: realm.set_item_text(i,title)
	entries = history.owners
	render()

func render():
	var index := 0
	for item in entries:
		if item.realm != realm.get_selected_id(): continue
		if index == rows.get_child_count():
			var link := Button.new()
			link.alignment = HORIZONTAL_ALIGNMENT_LEFT
			link.custom_minimum_size.y = 50
			link.pressed.connect(func(): visit.emit(link.get_meta("region"),link.get_meta("facility")))
			rows.add_child(link)
		var b: Button = rows.get_child(index)
		b.show()
		b.set_meta("region",int(item.region))
		b.set_meta("facility",int(item.id))
		Art.badge(b,"b-"+item.type,34)
		var title: String = tr(item.name) + (tr(" 저택") if item.type == "manor" else tr(" 금융가"))
		b.text = tr("%s\n시설 %s곳  ·  보유 %s레벨") % [title,UI.number(item.count),UI.number(item.levels)]
		if item.rent: b.text += tr("  ·  지대 %d곳") % item.rent
		Art.hint(b,"%s #%d" % [title,item.id],tr("보유 레벨은 각 시설에서 실제로 소유한 지분의 합입니다. 지대만 받는 소작지는 따로 셉니다.\n누르면 소유주의 산업 화면으로 이동합니다."))
		index += 1
	empty.visible = index == 0
	for i in range(index,rows.get_child_count()): rows.get_child(i).hide()
