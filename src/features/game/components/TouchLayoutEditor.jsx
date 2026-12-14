import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useDismissable } from "../../../components/layerStack.js";
import { t, useT } from "../../../i18n/index.js";
import { KickVisual, MoveVisual, TouchSlot, ViewVisual } from "./TouchControls.jsx";
import { useAreaSize } from "./useAreaSize.js";
import { CONTROLS, defaultLayout, MAX_SIZE, MIN_SIZE, moveSide, resolveLayout } from "./touchLayout.js";

const LABELS = { move: "Movement", kick: "Kick", view: "View" };
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

// Full-screen editor for the on-screen controls: drag a control to move it, pinch it (or use the
// slider) to resize it. onSave(layout) gets the layout for player.touch.layout (see touchLayout.js).
export default function TouchLayoutEditor({ mode = "joystick", opacity = 100, layout: savedLayout, onSave, onClose }) {
  useT();
  const [areaRef, area] = useAreaSize();
  const [edited, setEdited] = useState(null); // null until something changes: then a full layout
  const [isDefault, setIsDefault] = useState(false); // "Reset" pressed and nothing moved since
  const [selected, setSelected] = useState("move");
  const layout = edited ?? resolveLayout(savedLayout, area.width, area.height);
  useDismissable(onClose);
  // The settings window it is opened from would show through: hide it meanwhile.
  useEffect(() => {
    document.body.classList.add("touch-layout-editing");
    return () => document.body.classList.remove("touch-layout-editing");
  }, []);

  // Fingers on the controls: pointerId -> { x, y }; and the gesture they make on the selected control.
  const pointersRef = useRef(new Map());
  const gestureRef = useRef(null);

  const update = (control, item) => {
    setEdited({ ...layout, [control]: { ...layout[control], ...item } });
    setIsDefault(false);
  };

  // (Re)starts the gesture from the fingers now down: one drags, two pinch.
  const startGesture = (control, item) => {
    const points = [...pointersRef.current.values()];
    if (points.length === 0) gestureRef.current = null;
    else if (points.length === 1) gestureRef.current = { control, item, from: points[0] };
    else gestureRef.current = { control, item, distance: Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y) };
  };

  const slotHandlers = (control) => ({
    onPointerDown: (e) => {
      e.preventDefault();
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      if (gestureRef.current && gestureRef.current.control !== control) return; // one control at a time
      setSelected(control);
      pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      startGesture(control, layout[control]);
    },
    onPointerMove: (e) => {
      if (!pointersRef.current.has(e.pointerId)) return;
      pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const gesture = gestureRef.current;
      if (!gesture) return;
      const points = [...pointersRef.current.values()];
      if (gesture.from) {
        update(gesture.control, {
          x: clamp(gesture.item.x + (points[0].x - gesture.from.x) / area.width, 0, 1),
          y: clamp(gesture.item.y + (points[0].y - gesture.from.y) / area.height, 0, 1),
        });
      } else if (points.length >= 2 && gesture.distance > 0) {
        const distance = Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
        update(gesture.control, { size: clamp(gesture.item.size * distance / gesture.distance, MIN_SIZE, MAX_SIZE) });
      }
    },
    onPointerUp: (e) => endPointer(e, control),
    onPointerCancel: (e) => endPointer(e, control),
  });

  const endPointer = (e, control) => {
    if (!pointersRef.current.delete(e.pointerId)) return;
    startGesture(control, layout[control]);
  };

  const slot = (control, children) => (
    <TouchSlot
      key={control}
      item={layout[control]}
      area={area}
      className={`editing${selected === control ? " selected" : ""}`}
      {...slotHandlers(control)}
    >
      {children}
    </TouchSlot>
  );

  const size = Math.round(layout[selected].size * 100);

  return createPortal(
    <div className="touch-layout-editor">
      <div ref={areaRef} className="touch-controls" style={opacity < 100 ? { opacity: opacity / 100 } : undefined}>
        <div className={`touch-stick-area ${moveSide(layout)}`} />
        {slot("move", <MoveVisual mode={mode} />)}
        {slot("kick", <KickVisual />)}
        {slot("view", <ViewVisual level={1} tabIndex={-1} />)}
      </div>
      <div className="touch-layout-toolbar">
        <p>{t("Drag the controls to move them. Pinch one, or use the slider, to resize it.")}</p>
        <div className="touch-layout-size">
          <select value={selected} onChange={(e) => setSelected(e.target.value)}>
            {CONTROLS.map((control) => <option key={control} value={control}>{t(LABELS[control])}</option>)}
          </select>
          <input
            type="range"
            min={MIN_SIZE * 100}
            max={MAX_SIZE * 100}
            step={5}
            value={size}
            onChange={(e) => update(selected, { size: Number(e.target.value) / 100 })}
          />
          <span>{size}%</span>
        </div>
        <div className="buttons">
          <button
            type="button"
            onClick={() => {
              setEdited(defaultLayout(area.width, area.height));
              setIsDefault(true);
            }}
          >
            {t("Reset")}
          </button>
          <button type="button" onClick={onClose}>{t("Cancel")}</button>
          <button
            type="button"
            onClick={() => {
              // After "Reset", no saved layout: the classic spots, which fit every screen.
              onSave(isDefault ? undefined : edited ? layout : savedLayout);
              onClose();
            }}
          >
            {t("Save")}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
