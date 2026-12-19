extends VBoxContainer

signal picked(id: String)
var input := LineEdit.new()
var results := VBoxContainer.new()
var entries := []

func _ready():
	input.clear_button_enabled = true
	input.custom_minimum_size.y = 32
	add_child(input)
	add_child(results)
	results.hide()
	input.text_changed.connect(refresh)
	input.text_submitted.connect(func(_text):
		if results.get_child_count() == 1 and results.get_child(0) is Button:
			results.get_child(0).pressed.emit())

func configure(hint: String, items: Array):
	if input.placeholder_text == hint and entries == items: return
	input.placeholder_text = hint
	entries = items
	refresh(input.text)

func reset():
	input.clear()
	input.release_focus()
	refresh("")

func refresh(query: String):
	for child in results.get_children():
		results.remove_child(child)
		child.queue_free()
	var term := query.strip_edges().replace(" ","")
	results.visible = not term.is_empty()
	if term.is_empty(): return
	for entry in entries:
		if entry.text.replace(" ","").findn(term) < 0: continue
		var b := Button.new()
		b.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		b.custom_minimum_size.y = 32
		b.text = entry.label
		b.pressed.connect(select_entry.bind(entry.id))
		results.add_child(b)
	if results.get_child_count() == 0:
		var empty := Label.new()
		empty.text = "검색 결과가 없습니다."
		results.add_child(empty)

func select_entry(id: String):
	reset()
	picked.emit(id)
