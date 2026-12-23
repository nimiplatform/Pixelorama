extends Node

var _callbacks: Array[JavaScriptObject] = []


func _ready() -> void:
	if OS.has_feature("web"):
		call_deferred("_register_js_bridge")


func _register_js_bridge() -> void:
	var window_obj := JavaScriptBridge.get_interface("window")
	if window_obj == null:
		return

	JavaScriptBridge.eval(
		"""
		window.__PIXELORAMA_NIMI_BRIDGE__ = window.__PIXELORAMA_NIMI_BRIDGE__ || {};
		window.__PIXELORAMA_NIMI_BRIDGE__._raw = {};
		window.__PIXELORAMA_NIMI_BRIDGE__._invoke = function(name, argJson) {
			window.__PIXELORAMA_NIMI_BRIDGE__._lastResult = null;
			window.__PIXELORAMA_NIMI_BRIDGE__._lastError = null;
			var fn = window.__PIXELORAMA_NIMI_BRIDGE__._raw[name];
			if (typeof fn !== 'function') {
				throw new Error('Pixelorama NimiBridge method not registered: ' + name);
			}
			fn(argJson == null ? '' : String(argJson));
			if (window.__PIXELORAMA_NIMI_BRIDGE__._lastError) {
				throw new Error(window.__PIXELORAMA_NIMI_BRIDGE__._lastError);
			}
			return window.__PIXELORAMA_NIMI_BRIDGE__._lastResult;
		};
		""",
		true
	)

	var bridge_obj := JavaScriptBridge.get_interface("__PIXELORAMA_NIMI_BRIDGE__")
	if bridge_obj == null:
		return
	var raw_obj = bridge_obj._raw

	_bind_method(raw_obj, "getProjectSummary", _js_get_project_summary)
	_bind_method(raw_obj, "openPxoBase64", _js_open_pxo_base64)
	_bind_method(raw_obj, "exportPxoBase64", _js_export_pxo_base64)
	_bind_method(raw_obj, "addPixelLayer", _js_add_pixel_layer)
	_bind_method(raw_obj, "addTimelineFrame", _js_add_timeline_frame)
	_bind_method(raw_obj, "setPixelRgba", _js_set_pixel_rgba)
	_bind_method(raw_obj, "getPixelRgba", _js_get_pixel_rgba)
	_bind_method(raw_obj, "importSpriteLayer", _js_import_sprite_layer)
	_bind_method(raw_obj, "importPalette", _js_import_palette)
	_bind_method(raw_obj, "setProjectFps", _js_set_project_fps)

	bridge_obj.ready = true
	JavaScriptBridge.eval(
		"window.dispatchEvent(new CustomEvent('pixelorama:nimi-bridge-ready'));",
		true
	)


func _bind_method(raw_obj: Variant, method_name: String, callable: Callable) -> void:
	var cb := JavaScriptBridge.create_callback(callable)
	_callbacks.append(cb)
	raw_obj[method_name] = cb


func _set_result(value: Variant) -> void:
	var bridge_obj := JavaScriptBridge.get_interface("__PIXELORAMA_NIMI_BRIDGE__")
	if bridge_obj != null:
		bridge_obj._lastResult = JSON.stringify(value)


func _set_error(message: String) -> void:
	var bridge_obj := JavaScriptBridge.get_interface("__PIXELORAMA_NIMI_BRIDGE__")
	if bridge_obj != null:
		bridge_obj._lastError = message


func _parse_arg(args: Array) -> Dictionary:
	if args.is_empty():
		return {}
	var raw := str(args[0])
	if raw.is_empty():
		return {}
	var parsed = JSON.parse_string(raw)
	if typeof(parsed) == TYPE_DICTIONARY:
		return parsed
	return {}


func _build_project_summary() -> Dictionary:
	var project := Global.current_project
	if project == null:
		return {}
	var layers_out: Array[Dictionary] = []
	for idx in range(project.layers.size()):
		var layer := project.layers[idx]
		layers_out.append({
			"index": idx,
			"name": layer.name,
			"type": layer.get_layer_type(),
			"visible": layer.visible,
			"opacity": layer.opacity,
		})
	var durations: Array[float] = []
	for frame in project.frames:
		durations.append(frame.duration)
	return {
		"name": project.name,
		"width": project.size.x,
		"height": project.size.y,
		"fps": project.fps,
		"currentFrame": project.current_frame,
		"currentLayer": project.current_layer,
		"layerCount": project.layers.size(),
		"frameCount": project.frames.size(),
		"layers": layers_out,
		"frameDurations": durations,
		"pxoVersion": ProjectSettings.get_setting("application/config/Pxo_Version", 8),
		"hasChanged": project.has_changed,
	}


func _js_get_project_summary(_args: Array) -> void:
	if Global.current_project == null:
		_set_error("No active Pixelorama project.")
		return
	_set_result(_build_project_summary())


func _js_open_pxo_base64(args: Array) -> void:
	var payload := _parse_arg(args)
	var file_name := str(payload.get("fileName", "imported.pxo"))
	var b64 := str(payload.get("base64", ""))
	if b64.is_empty():
		_set_error("Missing base64 .pxo payload.")
		return
	var bytes := Marshalls.base64_to_raw(b64)
	if bytes.is_empty():
		_set_error("Decoded .pxo payload is empty.")
		return
	var safe_name := file_name.get_file()
	if not safe_name.to_lower().ends_with(".pxo"):
		safe_name += ".pxo"
	var temp_path := "user://%s" % safe_name
	var file := FileAccess.open(temp_path, FileAccess.WRITE)
	if file == null:
		_set_error("Unable to open temporary path for .pxo import.")
		return
	file.store_buffer(bytes)
	file.close()
	OpenSave.open_pxo_file(temp_path, false, true)
	DirAccess.remove_absolute(temp_path)
	if Global.current_project == null:
		_set_error("Failed to open .pxo project.")
		return
	_set_result(_build_project_summary())


func _js_export_pxo_base64(_args: Array) -> void:
	var project := Global.current_project
	if project == null:
		_set_error("No active Pixelorama project to export.")
		return
	var temp_path := "user://nimi_export_project.pxo"
	if FileAccess.file_exists(temp_path):
		DirAccess.remove_absolute(temp_path)
	var ok := OpenSave.save_pxo_file(temp_path, true, project)
	if not ok or not FileAccess.file_exists(temp_path):
		_set_error("Pixelorama OpenSave.save_pxo_file failed.")
		return
	var bytes := FileAccess.get_file_as_bytes(temp_path)
	DirAccess.remove_absolute(temp_path)
	if bytes.is_empty():
		_set_error("Exported .pxo file was empty.")
		return
	_set_result({
		"fileName": "%s.pxo" % project.name,
		"byteLength": bytes.size(),
		"base64": Marshalls.raw_to_base64(bytes),
	})


func _js_add_pixel_layer(args: Array) -> void:
	var project := Global.current_project
	if project == null:
		_set_error("No active Pixelorama project.")
		return
	var payload := _parse_arg(args)
	var layer_name := str(payload.get("name", "Layer %d" % (project.layers.size() + 1)))
	var new_layer := PixelLayer.new(project, layer_name)
	Global.animation_timeline.add_layer(new_layer, project)
	_set_result(_build_project_summary())


func _js_add_timeline_frame(_args: Array) -> void:
	var project := Global.current_project
	if project == null:
		_set_error("No active Pixelorama project.")
		return
	var frame_add_index := project.frames.size()
	var new_frame := project.new_empty_frame()
	project.undo_redo.create_action("Add Frame")
	project.undo_redo.add_do_method(project.add_frames.bind([new_frame], [frame_add_index]))
	project.undo_redo.add_undo_method(project.remove_frames.bind([frame_add_index]))
	project.undo_redo.add_do_method(project.change_cel.bind(frame_add_index))
	project.undo_redo.add_undo_method(project.change_cel.bind(project.current_frame))
	project.undo_redo.add_do_method(Global.undo_or_redo.bind(false))
	project.undo_redo.add_undo_method(Global.undo_or_redo.bind(true))
	project.undo_redo.commit_action()
	_set_result(_build_project_summary())


func _js_set_project_fps(args: Array) -> void:
	var project := Global.current_project
	if project == null:
		_set_error("No active Pixelorama project.")
		return
	var payload := _parse_arg(args)
	var fps := float(payload.get("fps", project.fps))
	if fps <= 0.0:
		_set_error("FPS must be positive.")
		return
	project.fps = fps
	project.has_changed = true
	_set_result(_build_project_summary())


func _js_set_pixel_rgba(args: Array) -> void:
	var project := Global.current_project
	if project == null:
		_set_error("No active Pixelorama project.")
		return
	var payload := _parse_arg(args)
	var frame_idx := int(payload.get("frame", project.current_frame))
	var layer_idx := int(payload.get("layer", project.current_layer))
	var x := int(payload.get("x", 0))
	var y := int(payload.get("y", 0))
	var r := clampi(int(payload.get("r", 0)), 0, 255)
	var g := clampi(int(payload.get("g", 0)), 0, 255)
	var b := clampi(int(payload.get("b", 0)), 0, 255)
	var a := clampi(int(payload.get("a", 255)), 0, 255)

	if frame_idx < 0 or frame_idx >= project.frames.size():
		_set_error("Frame index out of range.")
		return
	if layer_idx < 0 or layer_idx >= project.layers.size():
		_set_error("Layer index out of range.")
		return
	if x < 0 or y < 0 or x >= project.size.x or y >= project.size.y:
		_set_error("Pixel coordinates out of project bounds.")
		return

	var cel := project.frames[frame_idx].cels[layer_idx]
	if not (cel is PixelCel):
		_set_error("Target cel is not a PixelCel.")
		return
	var pixel_cel: PixelCel = cel
	var local_pos := pixel_cel.ensure_canvas_point_in_bounds(Vector2i(x, y))
	var img := pixel_cel.get_image()
	img.set_pixel(local_pos.x, local_pos.y, Color8(r, g, b, a))
	if img.is_indexed:
		img.convert_rgb_to_indexed()
	pixel_cel.update_texture()
	project.has_changed = true
	if is_instance_valid(Global.canvas):
		Global.canvas.queue_redraw()
	_set_result({"ok": true, "frame": frame_idx, "layer": layer_idx, "x": x, "y": y, "rgba": [r, g, b, a]})


func _js_get_pixel_rgba(args: Array) -> void:
	var project := Global.current_project
	if project == null:
		_set_error("No active Pixelorama project.")
		return
	var payload := _parse_arg(args)
	var frame_idx := int(payload.get("frame", project.current_frame))
	var layer_idx := int(payload.get("layer", project.current_layer))
	var x := int(payload.get("x", 0))
	var y := int(payload.get("y", 0))

	if frame_idx < 0 or frame_idx >= project.frames.size():
		_set_error("Frame index out of range.")
		return
	if layer_idx < 0 or layer_idx >= project.layers.size():
		_set_error("Layer index out of range.")
		return
	var cel := project.frames[frame_idx].cels[layer_idx]
	if not (cel is PixelCel):
		_set_error("Target cel is not a PixelCel.")
		return
	var pixel_cel: PixelCel = cel
	var img := pixel_cel.get_image()
	var local_pos := Vector2i(x, y) - pixel_cel.offset
	if local_pos.x < 0 or local_pos.y < 0 or local_pos.x >= img.get_width() or local_pos.y >= img.get_height():
		_set_result([0, 0, 0, 0])
		return
	var c := img.get_pixel(local_pos.x, local_pos.y)
	_set_result([c.r8, c.g8, c.b8, c.a8])


func _js_import_sprite_layer(args: Array) -> void:
	var project := Global.current_project
	if project == null:
		_set_error("No active Pixelorama project.")
		return
	var payload := _parse_arg(args)
	var layer_name := str(payload.get("layerName", "AI Sprite"))
	var width := int(payload.get("width", 16))
	var height := int(payload.get("height", 16))
	var pixels = payload.get("pixels", [])
	if width <= 0 or height <= 0 or typeof(pixels) != TYPE_ARRAY:
		_set_error("Invalid sprite dimensions or pixels array.")
		return

	var new_layer := PixelLayer.new(project, layer_name)
	Global.animation_timeline.add_layer(new_layer, project)
	var layer_idx := project.layers.find(new_layer)
	if layer_idx == -1:
		layer_idx = project.current_layer

	var cel := project.frames[project.current_frame].cels[layer_idx]
	if cel is PixelCel:
		var src_img := Image.create_empty(width, height, false, Image.FORMAT_RGBA8)
		for row_idx in range(min(height, pixels.size())):
			var row = pixels[row_idx]
			if typeof(row) != TYPE_ARRAY:
				continue
			for col_idx in range(min(width, row.size())):
				var hex := str(row[col_idx])
				if hex.is_empty() or hex == "." or hex == "transparent":
					continue
				if Color.html_is_valid(hex):
					src_img.set_pixel(col_idx, row_idx, Color.html(hex))
		var pixel_cel: PixelCel = cel
		pixel_cel.blit_image_to_cel(src_img)
		pixel_cel.update_texture()
		project.has_changed = true
		if is_instance_valid(Global.canvas):
			Global.canvas.queue_redraw()
	_set_result(_build_project_summary())


func _js_import_palette(args: Array) -> void:
	var payload := _parse_arg(args)
	var palette_name := str(payload.get("name", "AI Palette"))
	var colors = payload.get("colors", [])
	if typeof(colors) != TYPE_ARRAY or colors.is_empty():
		_set_error("Palette colors must be a non-empty array.")
		return

	var valid_colors: Array[Color] = []
	for item in colors:
		var hex := str(item)
		if Color.html_is_valid(hex):
			valid_colors.append(Color.html(hex))
	if valid_colors.is_empty():
		_set_error("No valid HTML colors in palette payload.")
		return

	var pal := Palette.new(palette_name, mini(valid_colors.size(), 8), ceili(float(valid_colors.size()) / 8.0), "Generated with Nimi AI")
	for idx in range(valid_colors.size()):
		pal.add_color(valid_colors[idx], idx)
	Palettes.add_palette_as_project_palette(pal)
	Palettes.select_palette(pal.name)
	_set_result({"name": pal.name, "colorCount": valid_colors.size()})
