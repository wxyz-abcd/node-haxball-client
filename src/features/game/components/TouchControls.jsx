import React, { useCallback, useEffect, useRef, useState } from "react";
import { useAreaSize } from "./useAreaSize.js";
import { directionBits, JOYSTICK_RADIUS, KICK, UP, DOWN, LEFT, RIGHT } from "./touchInput.js";
import { moveSide, resolveLayout } from "./touchLayout.js";
import { t, useT } from "../../../i18n/index.js";

// Movement control, kick button and "View" button, placed as player.touch.layout says
// (see touchLayout.js; the user arranges them in TouchLayoutEditor).
// mode "joystick": the stick appears where the thumb lands, anywhere on the movement half.
// mode "fixedJoystick" / "dpad": a stick or a cross stays at its spot and a touch anywhere on the
// movement half steers relative to its center (8 directions, sliding changes direction).
// The movement half is the side of the screen where the movement control is.
// Reports the held keys with onChange(bits) whenever they change.
// onViewPress (the "View" button showing the current zoom level) switches between two camera views.
// opacity: 10-100 (%), for all the controls.
export default React.memo(function TouchControls({ onChange, onViewPress, viewLevel, mode = "joystick", opacity = 100, layout: savedLayout }) {
  useT();
  const fixed = mode !== "joystick";
  const [areaRef, area] = useAreaSize();
  const layout = resolveLayout(savedLayout, area.width, area.height);
  const moveSize = layout.move.size;
  // While a thumb is on the stick: its center (x, y) and the knob offset (dx, dy) in screen px,
  // and where the controls area starts (left, top) to place a floating stick.
  const [stick, setStick] = useState(null);
  const fixedBaseRef = useRef(null);
  const [kicking, setKicking] = useState(false);
  const stickPointerRef = useRef(null);
  const kickPointersRef = useRef(new Set());
  const bitsRef = useRef({ move: 0, kick: 0 });
  const onChangeRef = useRef(onChange);
  useEffect(() => { onChangeRef.current = onChange; });

  const report = useCallback((move, kick) => {
    const prev = bitsRef.current;
    if (prev.move === move && prev.kick === kick) return;
    bitsRef.current = { move, kick };
    onChangeRef.current?.(move | kick);
  }, []);

  // Release everything when the controls go away (game stopped, room view opened, leaving).
  useEffect(() => () => onChangeRef.current?.(0), []);

  const radius = JOYSTICK_RADIUS * moveSize;

  // Moves the knob of a stick centered at (x, y) towards the pointer and reports the direction.
  const steer = (base, e) => {
    let dx = e.clientX - base.x, dy = e.clientY - base.y;
    const length = Math.hypot(dx, dy);
    if (length > radius) {
      dx *= radius / length;
      dy *= radius / length;
    }
    setStick({ ...base, dx, dy });
    report(directionBits(dx, dy, radius), bitsRef.current.kick);
  };

  const onStickDown = (e) => {
    if (stickPointerRef.current != null) return;
    e.preventDefault();
    stickPointerRef.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    const areaRect = areaRef.current.getBoundingClientRect();
    const origin = { left: areaRect.left, top: areaRect.top };
    const base = fixed ? fixedBaseRef.current?.getBoundingClientRect() : null;
    if (base) steer({ ...origin, x: base.left + base.width / 2, y: base.top + base.height / 2 }, e);
    else setStick({ ...origin, x: e.clientX, y: e.clientY, dx: 0, dy: 0 });
  };

  const onStickMove = (e) => {
    if (e.pointerId !== stickPointerRef.current || !stick) return;
    steer(stick, e);
  };

  const onStickUp = (e) => {
    if (e.pointerId !== stickPointerRef.current) return;
    stickPointerRef.current = null;
    setStick(null);
    report(0, bitsRef.current.kick);
  };

  const onKickDown = (e) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    kickPointersRef.current.add(e.pointerId);
    setKicking(true);
    report(bitsRef.current.move, KICK);
  };

  const onKickUp = (e) => {
    kickPointersRef.current.delete(e.pointerId);
    if (kickPointersRef.current.size > 0) return;
    setKicking(false);
    report(bitsRef.current.move, 0);
  };

  // The knob moves inside the scaled control, so its offset is in unscaled px.
  const knob = stick ? { dx: stick.dx / moveSize, dy: stick.dy / moveSize } : null;
  const floating = !fixed && stick;

  return (
    <div ref={areaRef} className="touch-controls" style={opacity < 100 ? { opacity: opacity / 100 } : undefined}>
      <div
        className={`touch-stick-area ${moveSide(layout)}`}
        onPointerDown={onStickDown}
        onPointerMove={onStickMove}
        onPointerUp={onStickUp}
        onPointerCancel={onStickUp}
      />
      <TouchSlot
        item={floating
          ? { ...layout.move, x: (stick.x - stick.left) / area.width, y: (stick.y - stick.top) / area.height }
          : layout.move}
        area={area}
      >
        <MoveVisual
          ref={fixedBaseRef}
          mode={floating ? "fixedJoystick" : mode}
          knob={knob}
          bits={stick ? directionBits(stick.dx, stick.dy, radius) : 0}
          active={!!stick}
        />
      </TouchSlot>
      <TouchSlot item={layout.kick} area={area}>
        <KickVisual
          active={kicking}
          role="button"
          aria-label={t("Kick")}
          onPointerDown={onKickDown}
          onPointerUp={onKickUp}
          onPointerCancel={onKickUp}
        />
      </TouchSlot>
      {onViewPress && (
        <TouchSlot item={layout.view} area={area}>
          {/* On touch down rather than click: Android sends no click for a second finger while the
              other one is on the stick, so the view could not be changed while moving. */}
          <ViewVisual
            level={viewLevel}
            onPointerDown={(e) => {
              e.preventDefault();
              onViewPress();
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") onViewPress();
            }}
          />
        </TouchSlot>
      )}
    </div>
  );
});

// Places a control with its center at its layout spot, scaled by its size.
export function TouchSlot({ item, area, className = "", children, ...props }) {
  return (
    <div
      className={`touch-slot${className ? ` ${className}` : ""}`}
      style={{ left: item.x * area.width, top: item.y * area.height, transform: `translate(-50%, -50%) scale(${item.size})` }}
      {...props}
    >
      {children}
    </div>
  );
}

// The movement control as it looks in a mode. knob: { dx, dy } offset of the stick, bits: lit D-pad arms.
export const MoveVisual = React.forwardRef(function MoveVisual({ mode, knob = null, bits = 0, active = false }, ref) {
  if (mode === "dpad") return <DPad ref={ref} bits={bits} />;
  if (mode === "joystick") return <div ref={ref} className="touch-stick-hint" />;
  return (
    <div ref={ref} className={`touch-stick-base${active ? " active" : ""}`}>
      <div className="touch-stick-knob" style={knob ? { transform: `translate(${knob.dx}px, ${knob.dy}px)` } : undefined} />
    </div>
  );
});

export function KickVisual({ active = false, ...props }) {
  return <div className={`touch-kick${active ? " active" : ""}`} {...props} />;
}

export function ViewVisual({ level, ...props }) {
  useT();
  return <button type="button" className="touch-view" {...props}>{t("View")} {level}</button>;
}

// A cross whose arms light up for the held directions (diagonals light two arms).
const DPad = React.forwardRef(function DPad({ bits }, ref) {
  const arm = (bit, name) => <div className={`touch-dpad-arm ${name}${bits & bit ? " active" : ""}`} />;
  return (
    <div ref={ref} className={`touch-dpad${bits ? " active" : ""}`}>
      {arm(UP, "up")}
      {arm(DOWN, "down")}
      {arm(LEFT, "left")}
      {arm(RIGHT, "right")}
    </div>
  );
});
